import { Injectable, Logger } from '@nestjs/common';
import { createSign } from 'crypto';
import { connect, IncomingHttpHeaders } from 'http2';
import { PrismaService } from '../prisma/prisma.service';

type ApnsPayload = {
  aps: {
    alert: {
      title: string;
      body: string;
    };
    sound?: string;
    badge?: number;
  };
  url?: string;
  type?: string;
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

  async registerToken(userId: string, token: string, environment = 'production') {
    const normalized = this.normalizeToken(token);
    if (!normalized) return { ok: false };
    const normalizedEnvironment = this.normalizeEnvironment(environment);

    await this.prisma.iosPushToken.upsert({
      where: { token: normalized },
      create: { token: normalized, userId, environment: normalizedEnvironment },
      update: { userId, environment: normalizedEnvironment },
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

  async notifyFriendRequest(receiverId: string, senderName: string, senderShareId: string) {
    await this.notifyUser(receiverId, {
      aps: {
        alert: {
          title: 'Новая заявка в друзья',
          body: `${senderName} хочет добавить тебя в друзья`,
        },
        sound: 'default',
        badge: 1,
      },
      type: 'friend_request',
      url: this.profileUrl(senderShareId),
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

  private async notifyUser(receiverId: string, payload: ApnsPayload) {
    if (!this.isConfigured()) return;

    const tokens = await this.prisma.iosPushToken.findMany({
      where: { userId: receiverId },
      select: { token: true, environment: true },
    });

    await Promise.all(
      tokens.map(({ token, environment }) =>
        this.send(token, payload, environment).catch(async (error) => {
          if (this.shouldDeleteToken(error)) {
            await this.prisma.iosPushToken.deleteMany({ where: { token } });
            this.logger.warn(`Removed invalid APNs token ${token.slice(0, 8)}…: ${String(error)}`);
            return;
          }

          this.logger.warn(`APNs send failed for token ${token.slice(0, 8)}…: ${String(error)}`);
        }),
      ),
    );
  }

  private profileUrl(shareId: string) {
    return `https://${process.env.PROJECT_WHOISIT_DOMAIN || 'whoisit.site'}/u/${shareId}`;
  }

  private async send(deviceToken: string, payload: ApnsPayload, environment: string) {
    const bundleId = process.env.APNS_BUNDLE_ID;
    if (!bundleId) return;

    const useSandbox = this.normalizeEnvironment(environment) === 'sandbox';
    const host = useSandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
    const jwt = this.getProviderToken();

    await new Promise<void>((resolve, reject) => {
      const client = connect(host);
      const req = client.request({
        ':method': 'POST',
        ':path': `/3/device/${deviceToken}`,
        authorization: `bearer ${jwt}`,
        'apns-topic': bundleId,
        'apns-push-type': 'alert',
        'apns-priority': '10',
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
      error.reason === 'BadDeviceToken' ||
      error.reason === 'DeviceTokenNotForTopic'
    );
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
    const signature = this.base64Url(sign.sign(privateKey));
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
      process.env.APNS_BUNDLE_ID &&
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
