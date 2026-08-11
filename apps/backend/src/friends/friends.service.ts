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
