import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { RedisService } from '../redis/redis.service';

type SessionPayload = {
  userId: string;
};

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'whoisit_sid';
const SESSION_TTL_SECONDS = Number(process.env.SESSION_TTL_SECONDS || 60 * 60 * 24 * 30);

@Injectable()
export class SessionService {
  constructor(private redis: RedisService) {}

  async createSession(res: Response, userId: string) {
    const sid = randomUUID();
    const key = this.getKey(sid);
    const payload: SessionPayload = { userId };
    await this.redis.raw.set(key, JSON.stringify(payload), 'EX', SESSION_TTL_SECONDS);
    res.setHeader('Set-Cookie', this.buildCookie(sid));
  }

  async destroySession(req: Request, res: Response) {
    const sid = this.getSessionIdFromRequest(req);
    if (sid) await this.redis.raw.del(this.getKey(sid));
    res.setHeader('Set-Cookie', this.buildCookie('', 0));
  }

  async getUserId(req: Request) {
    const sid = this.getSessionIdFromRequest(req);
    if (!sid) return null;
    const raw = await this.redis.raw.get(this.getKey(sid));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SessionPayload;
      await this.redis.raw.expire(this.getKey(sid), SESSION_TTL_SECONDS);
      return parsed.userId;
    } catch {
      return null;
    }
  }

  private getSessionIdFromRequest(req: Request) {
    const cookieHeader = req.headers.cookie;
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

  private buildCookie(value: string, maxAge = SESSION_TTL_SECONDS) {
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAge}`,
    ];

    const secureEnabled = process.env.SESSION_COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
    if (secureEnabled) parts.push('Secure');

    return parts.join('; ');
  }
}
