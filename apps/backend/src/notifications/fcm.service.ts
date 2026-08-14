import { Injectable, Logger } from '@nestjs/common';
import { App, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, MessagingPayload } from 'firebase-admin/messaging';
import { PrismaService } from '../prisma/prisma.service';

type PublicUser = {
  id: string;
  shareId: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
  phoneLast4: string | null;
};

@Injectable()
export class FcmService {
  private readonly logger = new Logger(FcmService.name);
  private app: App | null = null;

  constructor(private prisma: PrismaService) {}

  async registerToken(userId: string, token: string) {
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: false };

    await this.prisma.androidPushToken.upsert({
      where: { token: normalized },
      create: { token: normalized, userId },
      update: { userId },
    });

    return { ok: true };
  }

  async unregisterToken(userId: string, token: string) {
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: true };

    await this.prisma.androidPushToken.deleteMany({ where: { userId, token: normalized } });
    return { ok: true };
  }

  async notifyFriendRequest(receiverId: string, requestId: string, senderName: string, senderShareId: string) {
    await this.notifyUser(receiverId, {
      data: {
        type: 'friend_request',
        requestId,
        title: 'Новая заявка в друзья',
        body: `${senderName} хочет добавить тебя в друзья`,
        url: this.profileUrl(senderShareId),
        shareId: senderShareId,
      },
    });
  }

  async notifyFriendRequestRejected(receiverId: string, rejectingName: string, shareId: string) {
    await this.notifyUser(receiverId, {
      data: {
        type: 'friend_request_rejected',
        title: 'Заявка отклонена',
        body: `${rejectingName} отклонил твою заявку в друзья`,
        url: this.profileUrl(shareId),
      },
    });
  }

  async notifyFriendRequestCancelled(receiverId: string, requestId: string) {
    await this.notifyUser(receiverId, { data: { type: 'friend_request_cancelled', requestId } });
  }

  async notifyFriendRequestAccepted(receiverId: string, accepterName: string, accepterShareId: string) {
    await this.notifyUser(receiverId, {
      data: {
        type: 'friend_request_accepted',
        title: 'Заявка принята',
        body: `${accepterName} теперь у тебя в друзьях`,
        url: this.profileUrl(accepterShareId),
        shareId: accepterShareId,
      },
    });
  }

  async notifyIncomingCall(receiverId: string, callId: string, caller: PublicUser) {
    await this.notifyUser(receiverId, {
      data: {
        type: 'incoming_call',
        callId,
        callerId: caller.id,
        callerShareId: caller.shareId,
        callerName: caller.displayName || caller.email || caller.phoneLast4 || 'Пользователь Кто Там',
        callerAvatarUrl: caller.avatarUrl || '',
        callerPhoneLast4: caller.phoneLast4 || '',
      },
      android: {
        priority: 'high',
      },
    });
  }

  async notifyCallCancelled(receiverId: string, callId: string) {
    await this.notifyUser(receiverId, {
      data: { type: 'incoming_call_cancelled', callId },
      android: { priority: 'high' },
    });
  }

  async notifyMissedCall(receiverId: string, callId: string, caller: PublicUser) {
    await this.notifyUser(receiverId, {
      notification: {
        title: 'Пропущенный вызов',
        body: `${caller.displayName || caller.email || 'Пользователь Кто Там'} звонил тебе`,
      },
      data: {
        type: 'missed_call',
        callId,
        callerId: caller.id,
        callerShareId: caller.shareId,
      },
      android: {
        priority: 'high',
      },
    });
  }

  async notifyUserOnline(receiverId: string, user: PublicUser) {
    await this.notifyUser(receiverId, {
      notification: {
        title: 'Абонент снова в сети',
        body: `${user.displayName || user.email || 'Пользователь Кто Там'} появился в сети`,
      },
      data: {
        type: 'user_online',
        userId: user.id,
        shareId: user.shareId,
      },
      android: { priority: 'high' },
    });
  }

  async notifyUserAvailable(receiverId: string, user: PublicUser) {
    await this.notifyUser(receiverId, {
      notification: {
        title: 'Абонент закончил разговор',
        body: `${user.displayName || user.email || 'Пользователь Кто Там'} снова может ответить — позвоните ещё раз`,
      },
      data: { type: 'user_available', userId: user.id, shareId: user.shareId },
      android: { priority: 'high' },
    });
  }

  async notifyFriendsNearby(receiverId: string, body: string, focusUserIds: string[]) {
    return this.notifyUser(receiverId, {
      notification: { title: 'Вы рядом', body },
      data: {
        type: 'friends_nearby',
        title: 'Вы рядом',
        body,
        focusUserIds: JSON.stringify(focusUserIds),
        url: this.mapUrl(focusUserIds),
      },
      android: { priority: 'high' },
    });
  }

  async countTokens(userId: string) {
    return this.prisma.androidPushToken.count({ where: { userId } });
  }

  private async notifyUser(receiverId: string, payload: MessagingPayload & { android?: { priority: 'high' | 'normal' } }) {
    const app = this.getApp();
    if (!app) return false;

    const tokens = await this.prisma.androidPushToken.findMany({
      where: { userId: receiverId },
      select: { token: true },
    });
    if (!tokens.length) return false;

    const messaging = getMessaging(app);
    const results = await Promise.all(
      tokens.map(async ({ token }) => {
        try {
          await messaging.send({
            token,
            notification: payload.notification,
            data: payload.data,
            android: {
              priority: payload.android?.priority || 'high',
            },
          });
          return true;
        } catch (error) {
          if (this.shouldDeleteToken(error)) {
            await this.prisma.androidPushToken.deleteMany({ where: { token } });
            this.logger.warn(`Removed invalid FCM token ${token.slice(0, 10)}…: ${String(error)}`);
            return false;
          }
          this.logger.warn(`FCM send failed ${token.slice(0, 10)}…: ${String(error)}`);
          return false;
        }
      }),
    );
    return results.some(Boolean);
  }

  private getApp() {
    if (this.app) return this.app;
    if (getApps().length) {
      this.app = getApps()[0];
      return this.app;
    }

    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) return null;

    try {
      const serviceAccount = JSON.parse(raw);
      this.app = initializeApp({ credential: cert(serviceAccount) });
      return this.app;
    } catch (error) {
      this.logger.warn(`Firebase init failed: ${String(error)}`);
      return null;
    }
  }

  private normalizeToken(token: string) {
    const normalized = token.trim();
    return normalized.length >= 32 ? normalized : null;
  }

  private shouldDeleteToken(error: unknown) {
    const text = String(error);
    return (
      text.includes('registration-token-not-registered') ||
      text.includes('invalid-registration-token') ||
      text.includes('messaging/registration-token-not-registered')
    );
  }

  private profileUrl(shareId: string) {
    return `https://${process.env.PROJECT_WHOISIT_DOMAIN || 'whoisit.site'}/u/${shareId}`;
  }

  private mapUrl(userIds: string[]) {
    const focus = encodeURIComponent(userIds.join(','));
    return `https://${process.env.PROJECT_WHOISIT_DOMAIN || 'whoisit.site'}/map?focus=${focus}`;
  }
}
