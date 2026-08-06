import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService) {}

  login(login: string, password: string) {
    const expectedLogin = process.env.ADMIN_LOGIN || '';
    const expectedPassword = process.env.ADMIN_PASSWORD || '';
    if (!expectedLogin || !expectedPassword || !this.equal(login, expectedLogin) || !this.equal(password, expectedPassword)) {
      throw new UnauthorizedException();
    }
    const expires = Date.now() + 12 * 60 * 60 * 1000;
    const payload = `${login}.${expires}`;
    return `${Buffer.from(payload).toString('base64url')}.${this.sign(payload)}`;
  }

  assertSession(cookieHeader?: string) {
    const token = this.cookie(cookieHeader, 'whoisit_admin');
    if (!token) throw new UnauthorizedException();
    const [encoded, signature] = token.split('.');
    const payload = encoded ? Buffer.from(encoded, 'base64url').toString('utf8') : '';
    const splitAt = payload.lastIndexOf('.');
    const login = payload.slice(0, splitAt);
    const expires = Number(payload.slice(splitAt + 1));
    if (!signature || !login || !expires || expires < Date.now() || !this.equal(signature, this.sign(payload))) {
      throw new UnauthorizedException();
    }
  }

  async listReports() {
    return {
      reports: await this.prisma.userReport.findMany({
        include: {
          reporter: { select: { id: true, shareId: true, displayName: true, email: true, phoneLast4: true } },
          reported: { select: { id: true, shareId: true, displayName: true, email: true, phoneLast4: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    };
  }

  async updateReport(id: string, status: 'OPEN' | 'REVIEWED' | 'DISMISSED') {
    if (!['OPEN', 'REVIEWED', 'DISMISSED'].includes(status)) throw new UnauthorizedException();
    return this.prisma.userReport.update({ where: { id }, data: { status } });
  }

  async listSupportRequests() {
    return {
      supportRequests: await this.prisma.supportRequest.findMany({
        include: { user: { select: { id: true, shareId: true, displayName: true, email: true, phoneLast4: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    };
  }

  async updateSupportRequest(id: string, status: 'OPEN' | 'RESOLVED') {
    if (!['OPEN', 'RESOLVED'].includes(status)) throw new UnauthorizedException();
    return this.prisma.supportRequest.update({ where: { id }, data: { status } });
  }

  private sign(payload: string) {
    const secret = process.env.ADMIN_SESSION_SECRET || '';
    if (!secret) throw new UnauthorizedException('Admin session is not configured');
    return createHmac('sha256', secret).update(payload).digest('base64url');
  }

  private equal(a: string, b: string) {
    const aa = Buffer.from(a);
    const bb = Buffer.from(b);
    return aa.length === bb.length && timingSafeEqual(aa, bb);
  }

  private cookie(header: string | undefined, name: string) {
    return header?.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1);
  }
}
