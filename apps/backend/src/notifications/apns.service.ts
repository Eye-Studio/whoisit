import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createSign } from 'crypto';
import { connect, IncomingHttpHeaders } from 'http2';
import { PrismaService } from '../prisma/prisma.service';

type ApnsPayload = {
  aps: {
    alert?: {
      title: string;
      body: string;
    };
    sound?: string;
    badge?: number;
    'content-available'?: 1;
    'thread-id'?: string;
  };
  url?: string;
  type?: string;
  callId?: string;
  expiresAt?: number;
  requestId?: string;
  focusUserIds?: string[];
  caller?: {
    id: string;
    shareId: string;
    displayName: string | null;
    email: string | null;
    avatarUrl: string | null;
    phoneLast4: string | null;
  } | null;
};

class ApnsSendError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    body: string,
  ) {
    super(`status=${status} reason=${reason || 'unknown'} body=${body}`);
  }
}

@Injectable()
export class ApnsService {
  private readonly logger = new Logger(ApnsService.name);
  private cachedToken: { value: string; expiresAt: number } | null = null;

  constructor(private prisma: PrismaService) {}

  async registerToken(userId: string, token: string, environment = 'production', bundleId?: string) {
    const normalizedBundleId = this.normalizeBundleId(bundleId);
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: false };
    const normalizedEnvironment = this.normalizeEnvironment(environment);

    await this.prisma.iosPushToken.upsert({
      where: { token: normalized },
      create: { token: normalized, userId, environment: normalizedEnvironment, bundleId: normalizedBundleId },
      update: { userId, environment: normalizedEnvironment, bundleId: normalizedBundleId },
    });

    return { ok: true };
  }

  async unregisterToken(userId: string, token: string) {
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: true };

    await this.prisma.iosPushToken.deleteMany({
      where: {
        userId,
        token: normalized,
      },
    });

    return { ok: true };
  }

  async registerVoipToken(userId: string, token: string, environment = 'production', bundleId?: string) {
    const normalizedBundleId = this.normalizeBundleId(bundleId);
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: false };
    const normalizedEnvironment = this.normalizeEnvironment(environment);

    await this.prisma.iosVoipPushToken.upsert({
      where: { token: normalized },
      create: { token: normalized, userId, environment: normalizedEnvironment, bundleId: normalizedBundleId },
      update: { userId, environment: normalizedEnvironment, bundleId: normalizedBundleId },
    });

    return { ok: true };
  }

  async unregisterVoipToken(userId: string, token: string) {
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: true };

    await this.prisma.iosVoipPushToken.deleteMany({
      where: {
        userId,
        token: normalized,
      },
    });

    return { ok: true };
  }

  async notifyFriendRequest(receiverId: string, requestId: string, senderName: string, senderShareId: string) {
    await this.notifyUser(receiverId, {
      aps: {
        alert: {
          title: 'Новая заявка в друзья',
          body: `${senderName} хочет добавить тебя в друзья`,
        },
        sound: 'default',
        badge: 1,
        'thread-id': `friend-request-${requestId}`,
      },
      type: 'friend_request',
      requestId,
      url: this.profileUrl(senderShareId),
    });
  }

  async notifyFriendRequestRejected(receiverId: string, rejectingName: string, shareId: string) {
    await this.notifyUser(receiverId, {
      aps: { alert: { title: 'Заявка отклонена', body: `${rejectingName} отклонил твою заявку в друзья` }, sound: 'default' },
      type: 'friend_request_rejected',
      url: this.profileUrl(shareId),
    });
  }

  async notifyFriendRequestCancelled(receiverId: string, requestId: string) {
    await this.notifyUser(receiverId, {
      aps: { 'content-available': 1 },
      type: 'friend_request_cancelled',
      requestId,
    });
  }

  async notifyFriendRequestAccepted(receiverId: string, accepterName: string, accepterShareId: string) {
    await this.notifyUser(receiverId, {
      aps: {
        alert: {
          title: 'Заявка принята',
          body: `${accepterName} теперь у тебя в друзьях`,
        },
        sound: 'default',
        badge: 1,
      },
      type: 'friend_request_accepted',
      url: this.profileUrl(accepterShareId),
    });
  }

  async notifyIncomingCall(
    receiverId: string,
    callId: string,
    caller: NonNullable<ApnsPayload['caller']>,
  ) {
    if (!this.isConfigured()) return;

    const tokens = await this.prisma.iosVoipPushToken.findMany({
      where: { userId: receiverId },
      select: { token: true, environment: true, bundleId: true },
    });
    this.logger.log(`Sending incoming call VoIP push callId=${callId} receiver=${receiverId} tokens=${tokens.length}`);

    await Promise.all(
      tokens.map(({ token, environment, bundleId }) =>
        this.sendRegisteredToken(token, {
          aps: {
            'content-available': 1,
          },
          type: 'incoming_call',
          callId,
          expiresAt: Date.now() + 45_000,
          caller,
        }, environment, 'voip', bundleId),
      ),
    );
  }

  async notifyMissedCall(
    receiverId: string,
    callId: string,
    caller: NonNullable<ApnsPayload['caller']>,
  ) {
    await this.notifyUser(receiverId, {
      aps: {
        alert: {
          title: 'Пропущенный вызов',
          body: `${caller.displayName || caller.email || 'Пользователь Кто Там'} звонил тебе`,
        },
        sound: 'default',
        badge: 1,
      },
      type: 'missed_call',
      callId,
      caller,
      url: this.profileUrl(caller.shareId),
    });
  }

  async notifyUserOnline(receiverId: string, user: NonNullable<ApnsPayload['caller']>) {
    await this.notifyUser(receiverId, {
      aps: {
        alert: {
          title: 'Абонент снова в сети',
          body: `${user.displayName || user.email || 'Пользователь Кто Там'} появился в сети`,
        },
        sound: 'default',
      },
      type: 'user_online',
      caller: user,
      url: this.profileUrl(user.shareId),
    });
  }

  async notifyUserAvailable(receiverId: string, user: NonNullable<ApnsPayload['caller']>) {
    await this.notifyUser(receiverId, {
      aps: {
        alert: {
          title: 'Абонент закончил разговор',
          body: `${user.displayName || user.email || 'Пользователь Кто Там'} снова может ответить — позвоните ещё раз`,
        },
        sound: 'default',
      },
      type: 'user_available',
      caller: user,
      url: this.profileUrl(user.shareId),
    });
  }

  async notifyFriendsNearby(receiverId: string, body: string, focusUserIds: string[]) {
    return this.notifyUser(receiverId, {
      aps: { alert: { title: 'Вы рядом', body }, sound: 'default', 'thread-id': 'friends-nearby' },
      type: 'friends_nearby',
      focusUserIds,
      url: this.mapUrl(focusUserIds),
    });
  }

  async notifyCallCancelled(receiverId: string, callId: string) {
    await this.notifyUser(receiverId, {
      aps: { 'content-available': 1 },
      type: 'cancelled_call',
      callId,
    });
  }

  private async notifyUser(receiverId: string, payload: ApnsPayload) {
    if (!this.isConfigured()) return false;

    const tokens = await this.prisma.iosPushToken.findMany({
      where: { userId: receiverId },
      select: { token: true, environment: true, bundleId: true },
    });

    if (!tokens.length) return false;
    const results = await Promise.all(
      tokens.map(({ token, environment, bundleId }) =>
        this.sendRegisteredToken(
          token,
          payload,
          environment,
          payload.aps.alert ? 'alert' : 'background',
          bundleId,
        ),
      ),
    );
    return results.some(Boolean);
  }

  private async sendRegisteredToken(
    token: string,
    payload: ApnsPayload,
    environment: string,
    pushType: 'alert' | 'background' | 'voip',
    bundleId: string,
  ) {
    const normalizedEnvironment = this.normalizeEnvironment(environment);
    try {
      await this.send(token, payload, normalizedEnvironment, pushType, bundleId);
      if (pushType === 'voip') {
        this.logger.log(`APNs VoIP sent token=${token.slice(0, 8)}… env=${normalizedEnvironment} callId=${payload.callId || '-'}`);
      }
      return true;
    } catch (error) {
      // Development and App Store builds produce tokens for different APNs
      // gateways. Old clients or restored database rows can label a valid
      // token with the wrong environment. A single BadDeviceToken must not
      // make an otherwise reachable iPhone permanently uncallable.
      if (this.isEnvironmentMismatch(error)) {
        const fallbackEnvironment = normalizedEnvironment === 'sandbox' ? 'production' : 'sandbox';
        try {
          await this.send(token, payload, fallbackEnvironment, pushType, bundleId);
          if (pushType === 'voip') {
            await this.prisma.iosVoipPushToken.updateMany({
              where: { token },
              data: { environment: fallbackEnvironment },
            });
          } else {
            await this.prisma.iosPushToken.updateMany({
              where: { token },
              data: { environment: fallbackEnvironment },
            });
          }
          this.logger.warn(
            `Corrected APNs ${pushType} token environment token=${token.slice(0, 8)}… ${normalizedEnvironment}->${fallbackEnvironment}`,
          );
          return true;
        } catch (fallbackError) {
          await this.handleFailedRegisteredToken(token, pushType, fallbackError);
          return false;
        }
      }

      await this.handleFailedRegisteredToken(token, pushType, error);
      return false;
    }
  }

  private async handleFailedRegisteredToken(
    token: string,
    pushType: 'alert' | 'background' | 'voip',
    error: unknown,
  ) {
    const label = pushType === 'voip' ? 'APNs VoIP' : 'APNs';
    if (this.shouldDeleteToken(error)) {
      if (pushType === 'voip') {
        await this.prisma.iosVoipPushToken.deleteMany({ where: { token } });
      } else {
        await this.prisma.iosPushToken.deleteMany({ where: { token } });
      }
      this.logger.warn(`Removed invalid ${label} token ${token.slice(0, 8)}…: ${String(error)}`);
      return;
    }
    this.logger.warn(`${label} send failed for token ${token.slice(0, 8)}…: ${String(error)}`);
  }

  private profileUrl(shareId: string) {
    return `https://${process.env.PROJECT_WHOISIT_DOMAIN || 'whoisit.site'}/u/${shareId}`;
  }

  private mapUrl(userIds: string[]) {
    const focus = encodeURIComponent(userIds.join(','));
    return `https://${process.env.PROJECT_WHOISIT_DOMAIN || 'whoisit.site'}/map?focus=${focus}`;
  }

  private async send(deviceToken: string, payload: ApnsPayload, environment: string, pushType: 'alert' | 'background' | 'voip', bundleId: string) {
    const topic = this.topicFor(bundleId, pushType);

    const useSandbox = this.normalizeEnvironment(environment) === 'sandbox';
    const host = useSandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
    const jwt = this.getProviderToken();

    await new Promise<void>((resolve, reject) => {
      const client = connect(host);
      const req = client.request({
        ':method': 'POST',
        ':path': `/3/device/${deviceToken}`,
        authorization: `bearer ${jwt}`,
        'apns-topic': topic,
        'apns-push-type': pushType,
        'apns-priority': pushType === 'background' ? '5' : '10',
        // Never deliver an old incoming call when a powered-off phone returns.
        'apns-expiration': pushType === 'voip' ? '0' : String(Math.floor(Date.now() / 1000) + 86400),
        'content-type': 'application/json',
      });

      const chunks: Buffer[] = [];
      client.on('error', reject);
      req.on('response', (headers: IncomingHttpHeaders) => {
        const status = Number(headers[':status'] || 0);
        req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        req.on('end', () => {
          client.close();
          if (status >= 200 && status < 300) {
            resolve();
            return;
          }
          const body = Buffer.concat(chunks).toString('utf8');
          reject(new ApnsSendError(status, this.getApnsReason(body), body));
        });
      });
      req.on('error', (error) => {
        client.close();
        reject(error);
      });
      req.end(JSON.stringify(payload));
    });
  }

  private normalizeToken(token: string) {
    const normalized = token.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
    return normalized.length >= 32 ? normalized : null;
  }

  private normalizeBundleId(bundleId?: string) {
    // Missing field is an old client, independent of deployment defaults.
    const value = bundleId === undefined ? 'eye.whoisit' : bundleId;
    if (value !== 'eye.whoisit' && value !== 'site.whoisit.app') {
      throw new BadRequestException('Unsupported iOS bundle ID');
    }
    return value;
  }

  private topicFor(bundleId: string, pushType: 'alert' | 'background' | 'voip') {
    const appId = this.normalizeBundleId(bundleId);
    return pushType === 'voip' ? `${appId}.voip` : appId;
  }

  private normalizeEnvironment(environment: string) {
    return environment === 'sandbox' || environment === 'development' || environment === 'debug'
      ? 'sandbox'
      : 'production';
  }

  private getApnsReason(body: string) {
    try {
      const parsed = JSON.parse(body) as { reason?: string };
      return parsed.reason || '';
    } catch {
      return '';
    }
  }

  private shouldDeleteToken(error: unknown) {
    if (!(error instanceof ApnsSendError)) return false;
    return (
      error.status === 410 ||
      error.reason === 'Unregistered' ||
      error.reason === 'BadDeviceToken'
    );
  }

  private isEnvironmentMismatch(error: unknown) {
    return error instanceof ApnsSendError && error.reason === 'BadDeviceToken';
  }

  private getProviderToken() {
    const now = Math.floor(Date.now() / 1000);
    if (this.cachedToken && this.cachedToken.expiresAt > now + 60) return this.cachedToken.value;

    const teamId = this.requireEnv('APNS_TEAM_ID');
    const keyId = this.requireEnv('APNS_KEY_ID');
    const privateKey = this.getPrivateKey();
    const header = this.base64Url(JSON.stringify({ alg: 'ES256', kid: keyId }));
    const claims = this.base64Url(JSON.stringify({ iss: teamId, iat: now }));
    const signingInput = `${header}.${claims}`;
    const sign = createSign('sha256');
    sign.update(signingInput);
    sign.end();
    const signature = this.base64Url(sign.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }));
    const token = `${signingInput}.${signature}`;

    this.cachedToken = { value: token, expiresAt: now + 50 * 60 };
    return token;
  }

  private getPrivateKey() {
    const raw = process.env.APNS_PRIVATE_KEY || '';
    const base64 = process.env.APNS_PRIVATE_KEY_BASE64 || '';
    const key = raw || (base64 ? Buffer.from(base64, 'base64').toString('utf8') : '');
    if (!key) throw new Error('Missing APNS_PRIVATE_KEY or APNS_PRIVATE_KEY_BASE64');
    return key.replace(/\\n/g, '\n');
  }

  private isConfigured() {
    return Boolean(
      process.env.APNS_TEAM_ID &&
      process.env.APNS_KEY_ID &&
      (process.env.APNS_PRIVATE_KEY || process.env.APNS_PRIVATE_KEY_BASE64),
    );
  }

  private requireEnv(name: string) {
    const value = process.env[name];
    if (!value) throw new Error(`Missing ${name}`);
    return value;
  }

  private base64Url(value: string | Buffer) {
    return Buffer.from(value)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  }
}
