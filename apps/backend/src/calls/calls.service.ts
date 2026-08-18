import { Injectable } from '@nestjs/common';
import { CallOutcome, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CallsService {
  constructor(private prisma: PrismaService) {}

  async startDirectCall(callId: string, callerId: string, calleeId: string) {
    await this.prisma.$transaction([
      this.prisma.callLog.upsert({
        where: { userId_callId: { userId: callerId, callId } },
        update: { peerId: calleeId, direction: 'OUTGOING', outcome: 'RINGING', endedAt: null },
        create: {
          callId,
          userId: callerId,
          peerId: calleeId,
          direction: 'OUTGOING',
          outcome: 'RINGING',
        },
      }),
      this.prisma.callLog.upsert({
        where: { userId_callId: { userId: calleeId, callId } },
        update: { peerId: callerId, direction: 'INCOMING', outcome: 'RINGING', endedAt: null },
        create: {
          callId,
          userId: calleeId,
          peerId: callerId,
          direction: 'INCOMING',
          outcome: 'RINGING',
        },
      }),
    ]);
  }

  async markAnswered(callId: string, callerId: string, calleeId: string) {
    const answeredAt = new Date();
    await this.prisma.callLog.updateMany({
      where: { callId, userId: { in: [callerId, calleeId] } },
      data: { outcome: 'ANSWERED', answeredAt, endedAt: null },
    });
  }

  async markEnded(callId: string) {
    await this.prisma.callLog.updateMany({
      where: { callId, outcome: 'ANSWERED', endedAt: null },
      data: { endedAt: new Date() },
    });
  }

  async markDeclined(callId: string, callerId: string, calleeId: string) {
    await this.finishPair(callId, callerId, calleeId, 'OUTGOING_UNANSWERED', 'INCOMING_DECLINED');
  }

  async markCallerCancelled(callId: string, callerId: string, calleeId: string) {
    await this.finishPair(callId, callerId, calleeId, 'OUTGOING_CANCELLED', 'INCOMING_MISSED');
  }

  async markBusy(callId: string, callerId: string, calleeId: string) {
    await this.startDirectCall(callId, callerId, calleeId);
    await this.finishPair(callId, callerId, calleeId, 'OUTGOING_BUSY', 'INCOMING_MISSED');
  }

  async markUnavailable(callId: string, callerId: string, calleeId: string) {
    await this.startDirectCall(callId, callerId, calleeId);
    await this.finishPair(callId, callerId, calleeId, 'OUTGOING_OFFLINE', 'INCOMING_MISSED');
  }

  async listForUser(userId: string, limit = 50, before?: Date, since?: Date) {
    const take = Math.min(Math.max(limit, 1), 100);
    const startedAt: Prisma.DateTimeFilter = {};
    if (before) startedAt.lt = before;
    if (since) startedAt.gte = since;
    const rows = await this.prisma.callLog.findMany({
      where: {
        userId,
        outcome: { not: 'RINGING' },
        ...(before || since ? { startedAt } : {}),
      },
      orderBy: { startedAt: 'desc' },
      take: take + 1,
      include: {
        peer: {
          select: { id: true, shareId: true, displayName: true, email: true, phoneLast4: true, avatarUrl: true },
        },
      },
    });

    const hasMore = rows.length > take;
    const calls = hasMore ? rows.slice(0, take) : rows;
    return {
      calls,
      hasMore,
      nextBefore: hasMore ? calls[calls.length - 1]?.startedAt.toISOString() ?? null : null,
    };
  }

  async statusForUser(callId: string, userId: string) {
    const call = await this.prisma.callLog.findUnique({
      where: { userId_callId: { userId, callId } },
      select: { outcome: true, answeredAt: true, endedAt: true },
    });
    if (!call) return { exists: false, active: false, outcome: null };
    return {
      exists: true,
      active: call.endedAt === null && (call.outcome === 'RINGING' || call.outcome === 'ANSWERED'),
      outcome: call.outcome,
      answered: call.answeredAt !== null,
    };
  }

  private async finishPair(
    callId: string,
    callerId: string,
    calleeId: string,
    callerOutcome: CallOutcome,
    calleeOutcome: CallOutcome,
  ) {
    const endedAt = new Date();
    await this.prisma.$transaction([
      this.prisma.callLog.updateMany({
        where: { callId, userId: callerId },
        data: { outcome: callerOutcome, endedAt },
      }),
      this.prisma.callLog.updateMany({
        where: { callId, userId: calleeId },
        data: { outcome: calleeOutcome, endedAt },
      }),
    ]);
  }
}
