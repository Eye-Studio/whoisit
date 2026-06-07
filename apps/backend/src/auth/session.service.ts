import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { RedisService } from '../redis/redis.service';

type SessionPayload = {
  userId: string;
};

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'whoisit_sid';
const SESSION_TTL_SECONDS = Number(process.env.SESSION_TTL_SECONDS || 0);
const PERSISTENT_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365 * 10;
const MOBILE_AUTH_CODE_TTL_SECONDS = 10 * 60;
const MOBILE_LINK_CODE_TTL_SECONDS = 10 * 60;

@Injectable()
export class SessionService {
  constructor(private redis: RedisService) {}

  async createSession(res: Response, userId: string) {
    const sid = await this.createSessionId(userId);
    res.setHeader('Set-Cookie', this.buildCookie(sid));
    return sid;
  }

  async createSessionId(userId: string) {
    const sid = randomUUID();
    const key = this.getKey(sid);
    const payload: SessionPayload = { userId };
    if (SESSION_TTL_SECONDS > 0) {
      await this.redis.raw.set(key, JSON.stringify(payload), 'EX', SESSION_TTL_SECONDS);
    } else {
      await this.redis.raw.set(key, JSON.stringify(payload));
    }
    return sid;
  }

  getCookieName() {
    return SESSION_COOKIE_NAME;
  }

  async createMobileAuthCode(userId: string) {
    const code = randomUUID();
    await this.redis.raw.set(
      this.getMobileAuthCodeKey(code),
      JSON.stringify({ userId } satisfies SessionPayload),
      'EX',
      MOBILE_AUTH_CODE_TTL_SECONDS,
    );
    return code;
  }

  async consumeMobileAuthCode(code: string) {
    const key = this.getMobileAuthCodeKey(code);
    const raw = await this.redis.raw.get(key);
    if (!raw) return null;
    await this.redis.raw.del(key);

    try {
      const parsed = JSON.parse(raw) as SessionPayload;
      return this.createSessionId(parsed.userId);
    } catch {
      return null;
    }
  }

  async createMobileLinkCode(userId: string) {
    const code = randomUUID();
    await this.redis.raw.set(this.getMobileLinkCodeKey(code), userId, 'EX', MOBILE_LINK_CODE_TTL_SECONDS);
    return code;
  }

  async consumeMobileLinkCode(code: string) {
    const key = this.getMobileLinkCodeKey(code);
    const userId = await this.redis.raw.get(key);
    if (!userId) return null;
    await this.redis.raw.del(key);
    return userId;
  }

  async destroySession(req: Request, res: Response) {
    const sid = this.getSessionIdFromRequest(req);
    if (sid) await this.redis.raw.del(this.getKey(sid));
    res.setHeader('Set-Cookie', this.buildCookie('', 0));
  }

  async getUserId(req: Request) {
    const sid = this.getSessionIdFromRequest(req);
    return this.getUserIdFromSessionId(sid);
  }

  async getUserIdFromCookieHeader(cookieHeader: string | undefined) {
    const sid = this.getSessionIdFromCookieHeader(cookieHeader);
    return this.getUserIdFromSessionId(sid);
  }

  private async getUserIdFromSessionId(sid: string | null) {
    if (!sid) return null;
    const raw = await this.redis.raw.get(this.getKey(sid));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SessionPayload;
      if (SESSION_TTL_SECONDS > 0) {
        await this.redis.raw.expire(this.getKey(sid), SESSION_TTL_SECONDS);
      }
      return parsed.userId;
    } catch {
      return null;
    }
  }

  private getSessionIdFromRequest(req: Request) {
    return this.getSessionIdFromCookieHeader(req.headers.cookie);
  }

  private getSessionIdFromCookieHeader(cookieHeader: string | undefined) {
    if (!cookieHeader) return null;
    const cookies = cookieHeader.split(';');
    for (const pair of cookies) {
      const [name, ...rest] = pair.trim().split('=');
      if (name === SESSION_COOKIE_NAME) return decodeURIComponent(rest.join('='));
    }
    return null;
  }

  private getKey(sessionId: string) {
    return `session:${sessionId}`;
  }

  private getMobileAuthCodeKey(code: string) {
    return `mobile-auth:${code}`;
  }

  private getMobileLinkCodeKey(code: string) {
    return `mobile-link:${code}`;
  }

  private buildCookie(value: string, maxAge = SESSION_TTL_SECONDS) {
    const cookieMaxAge =
      maxAge === 0 && value !== '' ? PERSISTENT_COOKIE_MAX_AGE_SECONDS : maxAge;
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${cookieMaxAge}`,
    ];

    const secureEnabled = process.env.SESSION_COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
    if (secureEnabled) parts.push('Secure');

    return parts.join('; ');
  }
}
