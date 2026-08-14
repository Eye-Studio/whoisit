import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { ApnsService } from '../notifications/apns.service';
import { FcmService } from '../notifications/fcm.service';
import { PrismaService } from '../prisma/prisma.service';

type PublicUser = {
  id: string;
  shareId: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
  phoneLast4: string | null;
  profileLabel?: string | null;
};

type PublicUserRecord = PublicUser & {
  accounts?: Array<{
    provider: string;
    providerUserId: string;
    email: string | null;
    name: string | null;
    avatarUrl: string | null;
  }>;
};

@Injectable()
export class FriendsService {
  constructor(
    private prisma: PrismaService,
    private apnsService: ApnsService,
    private fcmService: FcmService,
  ) {}

  async getPublicProfile(viewerId: string, shareId: string) {
    const profile = await this.prisma.user.findUnique({
      where: { shareId },
      select: this.publicUserSelect(),
    });
    if (!profile) throw new NotFoundException('Profile not found');

    return {
      profile: this.toPublicUser(profile),
      friendshipStatus: await this.getFriendshipStatus(viewerId, profile.id),
      blockedByMe: await this.isBlockedBy(viewerId, profile.id),
    };
  }

  async getProfilePreview(shareId: string) {
    const profile = await this.prisma.user.findUnique({
      where: { shareId },
      select: this.publicUserSelect(),
    });
    if (!profile) throw new NotFoundException('Profile not found');

    const publicUser = this.toPublicUser(profile);
    const titleName = this.getDisplayName(publicUser);
    return {
      profile: publicUser,
      title: `${titleName} в Кто Там`,
      description: 'Открой профиль, отправь заявку в друзья и созвонитесь в Кто Там.',
      imageUrl: publicUser.avatarUrl || null,
    };
  }

  async sendFriendRequest(senderId: string, receiverShareId: string) {
    const receiver = await this.prisma.user.findUnique({
      where: { shareId: receiverShareId },
      select: { id: true },
    });
    if (!receiver) throw new NotFoundException('Profile not found');
    if (receiver.id === senderId) throw new BadRequestException('Cannot add yourself');
    if (await this.isBlockedEitherWay(senderId, receiver.id)) throw new BadRequestException('User is blocked');

    const alreadyFriends = await this.areFriends(senderId, receiver.id);
    if (alreadyFriends) {
      return { friendshipStatus: 'friends' };
    }

    const incoming = await this.prisma.friendRequest.findUnique({
      where: {
        senderId_receiverId: {
          senderId: receiver.id,
          receiverId: senderId,
        },
      },
    });

    if (incoming?.status === 'PENDING') {
      await this.acceptFriendRequest(senderId, incoming.id);
      return { friendshipStatus: 'friends' };
    }

    const existingOutgoing = await this.prisma.friendRequest.findUnique({
      where: {
        senderId_receiverId: {
          senderId,
          receiverId: receiver.id,
        },
      },
    });

    const request = existingOutgoing
      ? await this.prisma.friendRequest.update({
          where: { id: existingOutgoing.id },
          data: { status: 'PENDING' },
        })
      : await this.prisma.friendRequest.create({
          data: {
            senderId,
            receiverId: receiver.id,
          },
        });

    if (existingOutgoing?.status !== 'PENDING') {
      const sender = await this.prisma.user.findUnique({
        where: { id: senderId },
        select: this.publicUserSelect(),
      });
      if (sender) {
        const publicSender = this.toPublicUser(sender);
        await this.apnsService.notifyFriendRequest(receiver.id, request.id, this.getDisplayName(publicSender), publicSender.shareId);
        await this.fcmService.notifyFriendRequest(receiver.id, request.id, this.getDisplayName(publicSender), publicSender.shareId);
      }
    }

    return { request, friendshipStatus: 'outgoing_pending' };
  }

  async listFriends(userId: string) {
    const friendships = await this.prisma.friendship.findMany({
      where: { userId },
      include: {
        friend: {
          select: this.publicUserSelect(),
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return { friends: friendships.map((friendship) => this.toPublicUser(friendship.friend)) };
  }

  async setLocationSharing(userId: string, enabled: boolean) {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { locationSharingEnabled: enabled } }),
      ...(!enabled ? [this.prisma.userLocation.deleteMany({ where: { userId } })] : []),
    ]);
    return { enabled };
  }

  async setLocationPrecision(userId: string, enabled: boolean) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { locationPrecisionEnabled: enabled },
    });
    return { enabled };
  }

  async setLocationVisibility(userId: string, visibilityValue: string, friendIdsValue: string[]) {
    const visibility = visibilityValue === 'SELECTED' ? 'SELECTED' : visibilityValue === 'ALL_FRIENDS' ? 'ALL_FRIENDS' : null;
    if (!visibility) throw new BadRequestException('Invalid location visibility');
    const friendIds = [...new Set(friendIdsValue.filter((id) => typeof id === 'string' && id && id !== userId))];
    if (visibility === 'SELECTED') {
      const accepted = await this.prisma.friendship.count({ where: { userId, friendId: { in: friendIds } } });
      if (accepted !== friendIds.length) throw new BadRequestException('Location recipients must be friends');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { locationVisibility: visibility } }),
      this.prisma.locationShareRecipient.deleteMany({ where: { ownerId: userId } }),
      ...(visibility === 'SELECTED' && friendIds.length
        ? [this.prisma.locationShareRecipient.createMany({ data: friendIds.map((viewerId) => ({ ownerId: userId, viewerId })) })]
        : []),
    ]);
    return { visibility, friendIds: visibility === 'SELECTED' ? friendIds : [] };
  }

  async updateLocation(userId: string, latitudeValue: number, longitudeValue: number, accuracyValue?: number) {
    const latitude = Number(latitudeValue);
    const longitude = Number(longitudeValue);
    const accuracy = accuracyValue == null ? null : Number(accuracyValue);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10_000))) {
      throw new BadRequestException('Invalid location');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { locationSharingEnabled: true } });
    if (!user?.locationSharingEnabled) throw new BadRequestException('Location sharing is disabled');
    await this.prisma.userLocation.upsert({
      where: { userId },
      create: { userId, latitude, longitude, accuracy },
      update: { latitude, longitude, accuracy },
    });
    await this.processProximityEncounters(userId, latitude, longitude);
    return { ok: true };
  }

  private async processProximityEncounters(userId: string, latitude: number, longitude: number) {
    const owner = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, displayName: true, email: true, phoneLast4: true,
        locationVisibility: true,
        locationRecipients: { select: { viewerId: true } },
        friendships: {
          select: {
            friend: {
              select: {
                id: true, displayName: true, email: true, phoneLast4: true,
                locationSharingEnabled: true, locationVisibility: true,
                locationRecipients: { select: { viewerId: true } },
                location: { select: { latitude: true, longitude: true, updatedAt: true } },
              },
            },
          },
        },
      },
    });
    if (!owner) return;

    const ownerRecipients = new Set(owner.locationRecipients.map(({ viewerId }) => viewerId));
    const candidates = owner.friendships.flatMap(({ friend }) => {
      if (!friend.locationSharingEnabled || !friend.location) return [];
      if (Date.now() - friend.location.updatedAt.getTime() > 2 * 60 * 1000) return [];
      const ownerAllowsFriend = owner.locationVisibility === 'ALL_FRIENDS' || ownerRecipients.has(friend.id);
      const friendAllowsOwner = friend.locationVisibility === 'ALL_FRIENDS'
        || friend.locationRecipients.some(({ viewerId }) => viewerId === userId);
      if (!ownerAllowsFriend || !friendAllowsOwner) return [];
      const distance = this.distanceMeters(latitude, longitude, friend.location.latitude, friend.location.longitude);
      return [{ ...friend, distance }];
    });

    await Promise.all(candidates.filter(({ distance }) => distance > 3000).map(({ id }) => {
      const [userAId, userBId] = [userId, id].sort();
      return this.prisma.proximityEncounter.updateMany({
        where: { userAId, userBId, active: true },
        data: { active: false },
      });
    }));

    const close = candidates.filter(({ distance }) => distance <= 1000);
    if (!close.length) return;
    for (const friend of close) {
      await this.activateProximityPair(userId, friend.id);
    }
    // Mark every mutually-visible close pair in the same gathering at once,
    // otherwise B's next location update would repeat A's three-person alert.
    for (let left = 0; left < close.length; left += 1) {
      for (let right = left + 1; right < close.length; right += 1) {
        const a = close[left];
        const b = close[right];
        if (!a.location || !b.location) continue;
        if (this.distanceMeters(a.location.latitude, a.location.longitude, b.location.latitude, b.location.longitude) > 1000) continue;
        const areFriends = await this.prisma.friendship.count({ where: { userId: a.id, friendId: b.id } });
        const aAllows = a.locationVisibility === 'ALL_FRIENDS' || a.locationRecipients.some(({ viewerId }) => viewerId === b.id);
        const bAllows = b.locationVisibility === 'ALL_FRIENDS' || b.locationRecipients.some(({ viewerId }) => viewerId === a.id);
        if (areFriends && aAllows && bAllows) await this.activateProximityPair(a.id, b.id);
      }
    }

    const group = [
      {
        id: owner.id,
        displayName: owner.displayName,
        email: owner.email,
        phoneLast4: owner.phoneLast4,
        locationVisibility: owner.locationVisibility,
        locationRecipients: owner.locationRecipients,
        distance: 0,
      },
      ...close,
    ];
    await Promise.all(group.map(async (recipient) => {
      const possibleOthers = group.filter(({ id }) => id !== recipient.id);
      const directFriendIds = new Set((await this.prisma.friendship.findMany({
        where: { userId: recipient.id, friendId: { in: possibleOthers.map(({ id }) => id) } },
        select: { friendId: true },
      })).map(({ friendId }) => friendId));
      const recipientSharesWith = new Set(recipient.locationRecipients.map(({ viewerId }) => viewerId));
      const others = possibleOthers.filter((person) => {
        const personSharesWith = new Set(person.locationRecipients.map(({ viewerId }) => viewerId));
        const recipientAllows = recipient.locationVisibility === 'ALL_FRIENDS' || recipientSharesWith.has(person.id);
        const personAllows = person.locationVisibility === 'ALL_FRIENDS' || personSharesWith.has(recipient.id);
        return directFriendIds.has(person.id) && recipientAllows && personAllows;
      });
      if (!others.length) return;
      const encounterPairs = await Promise.all(others.map((person) => {
        const [userAId, userBId] = [recipient.id, person.id].sort();
        return this.prisma.proximityEncounter.findUnique({ where: { userAId_userBId: { userAId, userBId } } });
      }));
      const needsDelivery = encounterPairs.some((encounter) => encounter?.active && (
        encounter.userAId === recipient.id ? !encounter.notifiedUserA : !encounter.notifiedUserB
      ));
      if (!needsDelivery) return;
      const names = others.slice(0, 2).map((person) => person.displayName || person.email || person.phoneLast4 || 'Друг');
      const nearest = recipient.id === userId
        ? Math.min(...close.map(({ distance }) => distance))
        : recipient.distance;
      const body = others.length === 1
        ? `Смотрите, ${names[0]} в ${Math.max(1, Math.round(nearest))} м от вас — встретьтесь!`
        : `${names.join(' и ')} рядом с вами — самое время встретиться!`;
      const focusUserIds = [recipient.id, ...others.map(({ id }) => id)];
      const delivery = await Promise.all([
        this.apnsService.notifyFriendsNearby(recipient.id, body, focusUserIds),
        this.fcmService.notifyFriendsNearby(recipient.id, body, focusUserIds),
      ]);
      if (!delivery.some(Boolean)) return;
      await Promise.all(others.map((person) => {
        const [userAId, userBId] = [recipient.id, person.id].sort();
        return this.prisma.proximityEncounter.updateMany({
          where: { userAId, userBId, active: true },
          data: recipient.id === userAId
            ? { notifiedUserA: true, lastNotifiedAt: new Date() }
            : { notifiedUserB: true, lastNotifiedAt: new Date() },
        });
      }));
    }));
  }

  private async activateProximityPair(firstUserId: string, secondUserId: string) {
    const [userAId, userBId] = [firstUserId, secondUserId].sort();
    const rows = await this.prisma.$queryRaw<Array<{ userAId: string }>>`
      INSERT INTO "ProximityEncounter" ("userAId", "userBId", "active", "lastNotifiedAt", "updatedAt")
      VALUES (${userAId}, ${userBId}, true, NULL, NOW())
      ON CONFLICT ("userAId", "userBId") DO UPDATE
        SET "active" = true, "notifiedUserA" = false, "notifiedUserB" = false,
            "lastNotifiedAt" = NULL, "updatedAt" = NOW()
        WHERE "ProximityEncounter"."active" = false
      RETURNING "userAId"
    `;
    return rows.length > 0;
  }

  async listNearbyFriends(userId: string, latitudeValue: number, longitudeValue: number) {
    const latitude = Number(latitudeValue);
    const longitude = Number(longitudeValue);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new BadRequestException('Invalid location');
    }
    const viewer = await this.prisma.user.findUnique({ where: { id: userId }, select: { locationSharingEnabled: true } });
    if (!viewer?.locationSharingEnabled) throw new BadRequestException('Location sharing is disabled');
    const friendships = await this.prisma.friendship.findMany({
      where: { userId },
      select: {
        friend: {
          select: {
            id: true, shareId: true, displayName: true, email: true, avatarUrl: true, phoneLast4: true,
            locationSharingEnabled: true,
            locationVisibility: true,
            locationRecipients: { where: { viewerId: userId }, select: { viewerId: true } },
            location: { select: { latitude: true, longitude: true, accuracy: true, updatedAt: true } },
          },
        },
      },
    });
    const nearby = friendships.flatMap(({ friend }) => {
      const location = friend.location;
      const allowed = friend.locationVisibility === 'ALL_FRIENDS' || friend.locationRecipients.length > 0;
      // A weak or missing connection must not make an allowed friend vanish.
      // Return the last persisted point and let clients show how old it is.
      if (!allowed || !friend.locationSharingEnabled || !location) return [];
      const distanceMeters = this.distanceMeters(latitude, longitude, location.latitude, location.longitude);
      return [{
        user: this.toPublicUser(friend),
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
        updatedAt: location.updatedAt,
        distanceMeters: Math.round(distanceMeters),
      }];
    });
    return { radiusMeters: 3000, friends: nearby };
  }

  private distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
    const radians = (degrees: number) => degrees * Math.PI / 180;
    const dLat = radians(lat2 - lat1);
    const dLon = radians(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  async removeFriend(userId: string, friendId: string) {
    if (userId === friendId) throw new BadRequestException('Cannot remove yourself');
    await this.prisma.$transaction([
      this.prisma.friendship.deleteMany({
        where: { OR: [{ userId, friendId }, { userId: friendId, friendId: userId }] },
      }),
      this.prisma.friendRequest.updateMany({
        where: {
          status: 'ACCEPTED',
          OR: [
            { senderId: userId, receiverId: friendId },
            { senderId: friendId, receiverId: userId },
          ],
        },
        data: { status: 'REJECTED' },
      }),
    ]);
    return { ok: true };
  }

  async listIncomingRequests(userId: string) {
    const requests = await this.prisma.friendRequest.findMany({
      where: {
        receiverId: userId,
        status: 'PENDING',
      },
      include: {
        sender: {
          select: this.publicUserSelect(),
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sentRequests = await this.prisma.friendRequest.findMany({
      where: {
        senderId: userId,
        status: 'PENDING',
      },
      include: {
        receiver: {
          select: this.publicUserSelect(),
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      requests: requests.map((request) => ({
        ...request,
        sender: this.toPublicUser(request.sender),
      })),
      sentRequests: sentRequests.map((request) => ({
        ...request,
        receiver: this.toPublicUser(request.receiver),
      })),
    };
  }

  async lookupContacts(userId: string, phoneNumbers: string[]) {
    const hashes = Array.from(
      new Set(
        phoneNumbers
          .map((phoneNumber) => this.normalizePhoneNumber(phoneNumber))
          .filter((phoneNumber): phoneNumber is string => Boolean(phoneNumber))
          .map((phoneNumber) => this.hashPhoneNumber(phoneNumber)),
      ),
    );

    if (hashes.length === 0) return { contacts: [] };

    const users = await this.prisma.user.findMany({
      where: {
        id: { not: userId },
        phoneNumberHash: { in: hashes },
        phoneVerifiedAt: { not: null },
      },
      select: this.publicUserSelect(),
      take: 200,
    });

    const contacts = await Promise.all(
      users.map(async (user) => ({
        user: this.toPublicUser(user),
        friendshipStatus: await this.getFriendshipStatus(userId, user.id),
      })),
    );

    return { contacts: contacts.filter((contact) => contact.friendshipStatus !== 'blocked') };
  }

  async acceptFriendRequest(userId: string, requestId: string) {
    const request = await this.prisma.friendRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || request.receiverId !== userId) throw new NotFoundException('Friend request not found');
    if (request.status !== 'PENDING') return { ok: true };

    await this.prisma.$transaction([
      this.prisma.friendRequest.update({
        where: { id: request.id },
        data: { status: 'ACCEPTED' },
      }),
      this.prisma.friendship.upsert({
        where: {
          userId_friendId: {
            userId: request.senderId,
            friendId: request.receiverId,
          },
        },
        create: {
          userId: request.senderId,
          friendId: request.receiverId,
        },
        update: {},
      }),
      this.prisma.friendship.upsert({
        where: {
          userId_friendId: {
            userId: request.receiverId,
            friendId: request.senderId,
          },
        },
        create: {
          userId: request.receiverId,
          friendId: request.senderId,
        },
        update: {},
      }),
    ]);

    const receiver = await this.prisma.user.findUnique({
      where: { id: request.receiverId },
      select: this.publicUserSelect(),
    });
    if (receiver) {
      const publicReceiver = this.toPublicUser(receiver);
      await this.apnsService.notifyFriendRequestAccepted(
        request.senderId,
        this.getDisplayName(publicReceiver),
        publicReceiver.shareId,
      );
      await this.fcmService.notifyFriendRequestAccepted(
        request.senderId,
        this.getDisplayName(publicReceiver),
        publicReceiver.shareId,
      );
    }

    return { ok: true };
  }

  async rejectFriendRequest(userId: string, requestId: string) {
    const request = await this.prisma.friendRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || request.receiverId !== userId) throw new NotFoundException('Friend request not found');

    await this.prisma.friendRequest.update({
      where: { id: request.id },
      data: { status: 'REJECTED' },
    });

    const receiver = await this.prisma.user.findUnique({ where: { id: userId }, select: this.publicUserSelect() });
    if (receiver) {
      const user = this.toPublicUser(receiver);
      await this.apnsService.notifyFriendRequestRejected(request.senderId, this.getDisplayName(user), user.shareId);
      await this.fcmService.notifyFriendRequestRejected(request.senderId, this.getDisplayName(user), user.shareId);
    }

    return { ok: true };
  }

  async cancelFriendRequest(userId: string, requestId: string) {
    const request = await this.prisma.friendRequest.findUnique({ where: { id: requestId } });
    if (!request || request.senderId !== userId) throw new NotFoundException('Friend request not found');
    if (request.status !== 'PENDING') return { ok: true };
    await this.prisma.friendRequest.update({ where: { id: request.id }, data: { status: 'REJECTED' } });
    await this.apnsService.notifyFriendRequestCancelled(request.receiverId, request.id);
    await this.fcmService.notifyFriendRequestCancelled(request.receiverId, request.id);
    return { ok: true };
  }

  async blockUser(userId: string, shareId: string) {
    const target = await this.prisma.user.findUnique({ where: { shareId }, select: { id: true } });
    if (!target) throw new NotFoundException('Profile not found');
    if (target.id === userId) throw new BadRequestException('Cannot block yourself');
    await this.prisma.$transaction([
      this.prisma.userBlock.upsert({
        where: { blockerId_blockedId: { blockerId: userId, blockedId: target.id } },
        create: { blockerId: userId, blockedId: target.id },
        update: {},
      }),
      this.prisma.friendship.deleteMany({
        where: { OR: [{ userId, friendId: target.id }, { userId: target.id, friendId: userId }] },
      }),
      this.prisma.friendRequest.deleteMany({
        where: { OR: [{ senderId: userId, receiverId: target.id }, { senderId: target.id, receiverId: userId }] },
      }),
    ]);
    return { ok: true };
  }

  async unblockUser(userId: string, blockedId: string) {
    await this.prisma.userBlock.deleteMany({ where: { blockerId: userId, blockedId } });
    return { ok: true };
  }

  async listBlockedUsers(userId: string) {
    const blocks = await this.prisma.userBlock.findMany({
      where: { blockerId: userId },
      include: { blocked: { select: this.publicUserSelect() } },
      orderBy: { createdAt: 'desc' },
    });
    return { blockedUsers: blocks.map((block) => this.toPublicUser(block.blocked)) };
  }

  async reportUser(userId: string, shareId: string, reason: string, details?: string) {
    const cleanReason = reason.trim().slice(0, 120);
    const cleanDetails = details?.trim().slice(0, 2000) || null;
    if (!cleanReason) throw new BadRequestException('Reason is required');
    const target = await this.prisma.user.findUnique({ where: { shareId }, select: { id: true } });
    if (!target) throw new NotFoundException('Profile not found');
    if (target.id === userId) throw new BadRequestException('Cannot report yourself');
    const report = await this.prisma.userReport.create({
      data: { reporterId: userId, reportedId: target.id, reason: cleanReason, details: cleanDetails },
    });
    return { ok: true, reportId: report.id };
  }

  private async getFriendshipStatus(viewerId: string, profileId: string) {
    if (viewerId === profileId) return 'self';
    if (await this.isBlockedEitherWay(viewerId, profileId)) return 'blocked';

    const friendship = await this.prisma.friendship.findUnique({
      where: {
        userId_friendId: {
          userId: viewerId,
          friendId: profileId,
        },
      },
    });
    if (friendship) return 'friends';

    const outgoing = await this.prisma.friendRequest.findUnique({
      where: {
        senderId_receiverId: {
          senderId: viewerId,
          receiverId: profileId,
        },
      },
    });
    if (outgoing?.status === 'PENDING') return 'outgoing_pending';

    const incoming = await this.prisma.friendRequest.findUnique({
      where: {
        senderId_receiverId: {
          senderId: profileId,
          receiverId: viewerId,
        },
      },
    });
    if (incoming?.status === 'PENDING') return 'incoming_pending';

    return 'none';
  }

  private async isBlockedBy(blockerId: string, blockedId: string) {
    return Boolean(await this.prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      select: { id: true },
    }));
  }

  private async isBlockedEitherWay(firstId: string, secondId: string) {
    return Boolean(await this.prisma.userBlock.findFirst({
      where: { OR: [{ blockerId: firstId, blockedId: secondId }, { blockerId: secondId, blockedId: firstId }] },
      select: { id: true },
    }));
  }

  private async areFriends(userId: string, friendId: string) {
    const friendship = await this.prisma.friendship.findUnique({
      where: {
        userId_friendId: {
          userId,
          friendId,
        },
      },
    });
    return Boolean(friendship);
  }

  private publicUserSelect() {
    return {
      id: true,
      shareId: true,
      displayName: true,
      email: true,
      avatarUrl: true,
      phoneLast4: true,
      accounts: {
        select: {
          provider: true,
          providerUserId: true,
          email: true,
          name: true,
          avatarUrl: true,
        },
      },
    };
  }

  private getDisplayName(user: PublicUser) {
    return user.displayName || user.email || user.profileLabel || (user.phoneLast4 ? `Пользователь •••• ${user.phoneLast4}` : 'Пользователь Кто Там');
  }

  private toPublicUser(user: PublicUserRecord): PublicUser {
    const { accounts = [], ...publicUser } = user;
    const identity = this.getAccountIdentity(accounts);
    return {
      ...publicUser,
      email: publicUser.email || identity.email || null,
      displayName: publicUser.displayName || identity.name || null,
      avatarUrl: publicUser.avatarUrl || identity.avatarUrl || null,
      profileLabel: identity.label,
    };
  }

  private getAccountIdentity(accounts: NonNullable<PublicUserRecord['accounts']>) {
    const namedAccount = accounts.find((account) => this.cleanString(account.name));
    const emailAccount = accounts.find((account) => this.cleanString(account.email));
    const avatarAccount = accounts.find((account) => this.cleanString(account.avatarUrl));
    const vkAccount = accounts.find((account) => account.provider === 'vk');
    const labeledAccount = accounts.find((account) => {
      if (account.provider === 'vk') return this.cleanString(account.providerUserId);
      return this.cleanString(account.provider);
    });

    return {
      name: this.cleanString(namedAccount?.name) || (vkAccount ? `VK ID ${vkAccount.providerUserId}` : null),
      email: this.cleanString(emailAccount?.email),
      avatarUrl: this.cleanString(avatarAccount?.avatarUrl),
      label: this.getAccountLabel(labeledAccount),
    };
  }

  private getAccountLabel(account?: NonNullable<PublicUserRecord['accounts']>[number]) {
    if (!account) return null;
    if (account.provider === 'vk') {
      const id = this.cleanString(account.providerUserId);
      return id ? `VK ID ${id}` : 'VK';
    }
    if (account.provider === 'google') return 'Google';
    if (account.provider === 'yandex') return 'Yandex';
    if (account.provider === 'apple') return 'Apple';
    if (account.provider === 'facebook') return 'Facebook';
    return this.cleanString(account.provider);
  }

  private cleanString(value?: string | null) {
    const trimmed = value?.trim();
    return trimmed || null;
  }

  private normalizePhoneNumber(value: string) {
    const trimmed = value.trim();
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return null;
    return `+${digits}`;
  }

  private hashPhoneNumber(phoneNumber: string) {
    const secret = process.env.PHONE_HASH_SECRET;
    if (!secret) throw new BadRequestException('Missing PHONE_HASH_SECRET');
    return createHash('sha256').update(`${secret}:${phoneNumber}`).digest('hex');
  }
}
