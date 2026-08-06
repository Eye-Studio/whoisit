import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SupportService {
  constructor(private prisma: PrismaService) {}

  async create(input: { userId?: string | null; email?: string; subject?: string; message?: string; website?: string }) {
    // A filled honeypot is acknowledged without storing spam.
    if (input.website?.trim()) return { ok: true };

    const email = input.email?.trim().toLowerCase() || '';
    const subject = input.subject?.trim() || '';
    const message = input.message?.trim() || '';
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) throw new BadRequestException('Invalid email');
    if (subject.length < 3 || subject.length > 120) throw new BadRequestException('Invalid subject');
    if (message.length < 10 || message.length > 4000) throw new BadRequestException('Invalid message');

    const request = await this.prisma.supportRequest.create({
      data: { userId: input.userId || null, email, subject, message },
      select: { id: true },
    });
    return { ok: true, requestId: request.id };
  }
}
