import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { randomUUID } from 'crypto';
import { SessionService } from '../auth/session.service';
import { CallsService } from '../calls/calls.service';
import { ApnsService } from '../notifications/apns.service';
import { FcmService } from '../notifications/fcm.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

type SignalPayload =
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; candidate: RTCIceCandidateInit }
  | { type: 'hangup' };

type DirectCall = {
  id: string;
  callerSocketId: string;
  callerUserId: string;
  calleeUserId: string;
  deliveryAttempt: number;
};

type PersistedActiveCall = {
  id: string;
  callerUserId: string;
  calleeUserId: string;
  callerSocketId: string;
  calleeSocketId: string;
};

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN || true,
    credentials: true,
  },
  connectionStateRecovery: {
    maxDisconnectionDuration: 30_000,
    skipMiddlewares: false,
  },
})
export class SignalingGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SignalingGateway.name);

  @WebSocketServer()
  private io!: Server;

  // очередь ожидания: первый пришёл — первый получил собеседника
  private waitingQueue: string[] = [];

  // пары: socketId -> peerSocketId
  private peerBySocket = new Map<string, string>();
  private activeDirectCallIdBySocket = new Map<string, string>();

  private userIdBySocket = new Map<string, string>();
  private socketsByUserId = new Map<string, Set<string>>();
  private directCalls = new Map<string, DirectCall>();
  private disconnectCleanupTimers = new Map<string, NodeJS.Timeout>();
  private directDeliveryTimers = new Map<string, NodeJS.Timeout>();
  private presenceSubscriptions = new Map<string, Set<string>>();
  private foregroundSockets = new Set<string>();
  private restoringActiveSockets = new Map<string, { caller?: string; callee?: string }>();
  private activeCallLeaseTimer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private sessionService: SessionService,
    private apnsService: ApnsService,
    private fcmService: FcmService,
    private callsService: CallsService,
    private redis: RedisService,
  ) {}

  onModuleInit() {
    this.activeCallLeaseTimer = setInterval(() => {
      void this.refreshActiveCallLeases().catch((error) =>
        this.logger.error('Failed refreshing active call leases', error));
    }, 30_000);
  }

  onModuleDestroy() {
    if (this.activeCallLeaseTimer) clearInterval(this.activeCallLeaseTimer);
  }

  private activeCallKey(callId: string) { return `whoisit:call:active:${callId}`; }
  private userActiveCallKey(userId: string) { return `whoisit:user:${userId}:active-call`; }
  private pendingCallKey(callId: string) { return `whoisit:call:pending:${callId}`; }
  private userPendingCallKey(userId: string) { return `whoisit:user:${userId}:pending-call`; }

  private async persistPendingCall(call: DirectCall) {
    await this.redis.raw.multi()
      .set(this.pendingCallKey(call.id), JSON.stringify(call), 'EX', 90)
      .set(this.userPendingCallKey(call.callerUserId), call.id, 'EX', 90)
      .set(this.userPendingCallKey(call.calleeUserId), call.id, 'EX', 90)
      .exec();
  }

  private async removePersistedPendingCall(call: DirectCall) {
    await this.redis.raw.del(
      this.pendingCallKey(call.id),
      this.userPendingCallKey(call.callerUserId),
      this.userPendingCallKey(call.calleeUserId),
    );
  }

  private async restorePersistedPendingCall(socket: Socket, userId: string) {
    const callId = await this.redis.raw.get(this.userPendingCallKey(userId));
    if (!callId) return;
    const raw = await this.redis.raw.get(this.pendingCallKey(callId));
    if (!raw) {
      await this.redis.raw.del(this.userPendingCallKey(userId));
      return;
    }
    let call: DirectCall;
    try {
      call = JSON.parse(raw) as DirectCall;
    } catch {
      await this.redis.raw.del(this.pendingCallKey(callId), this.userPendingCallKey(userId));
      return;
    }
    if (call.callerUserId !== userId && call.calleeUserId !== userId) return;
    const existing = this.directCalls.get(call.id);
    if (existing) call = existing;
    if (call.callerUserId === userId) call.callerSocketId = socket.id;
    this.directCalls.set(call.id, call);
    await this.persistPendingCall(call);
    if (call.calleeUserId === userId) {
      const caller = await this.getPublicUser(call.callerUserId);
      socket.emit('direct:incoming', { callId: call.id, from: caller });
      this.markDirectCallRinging(call);
    } else {
      socket.emit('direct:outgoing', { callId: call.id, friendId: call.calleeUserId, resumed: true });
      this.scheduleDirectDeliveryCheck(call.id);
    }
    this.logger.log(`Restored pending direct call ${call.id} role=${call.callerUserId === userId ? 'caller' : 'callee'}`);
  }

  private async persistActiveCall(call: PersistedActiveCall) {
    const value = JSON.stringify(call);
    await this.redis.raw.multi()
      .set(this.activeCallKey(call.id), value, 'EX', 180)
      .set(this.userActiveCallKey(call.callerUserId), call.id, 'EX', 180)
      .set(this.userActiveCallKey(call.calleeUserId), call.id, 'EX', 180)
      .exec();
  }

  private async refreshActiveCallLeases() {
    const callIds = new Set(this.activeDirectCallIdBySocket.values());
    for (const callId of callIds) {
      const raw = await this.redis.raw.get(this.activeCallKey(callId));
      if (!raw) continue;
      const call = JSON.parse(raw) as PersistedActiveCall;
      await this.redis.raw.multi()
        .expire(this.activeCallKey(callId), 180)
        .expire(this.userActiveCallKey(call.callerUserId), 180)
        .expire(this.userActiveCallKey(call.calleeUserId), 180)
        .exec();
    }
  }

  private async removePersistedActiveCall(callId: string, participantUserIds: string[]) {
    await this.redis.raw.del(
      this.activeCallKey(callId),
      ...participantUserIds.map((userId) => this.userActiveCallKey(userId)),
    );
    this.restoringActiveSockets.delete(callId);
  }

  /**
   * Socket ids are process/connection scoped and are deliberately not treated
   * as durable identities. Redis keeps the call id and participants; after a
   * backend restart both authenticated clients receive fresh socket ids and we
   * rebuild the routing maps without ending the WebRTC call.
   */
  private async restorePersistedActiveCall(socketId: string, userId: string): Promise<boolean> {
    const callId = await this.redis.raw.get(this.userActiveCallKey(userId));
    if (!callId) return false;
    const raw = await this.redis.raw.get(this.activeCallKey(callId));
    if (!raw) {
      await this.redis.raw.del(this.userActiveCallKey(userId));
      return false;
    }

    let call: PersistedActiveCall;
    try {
      call = JSON.parse(raw) as PersistedActiveCall;
    } catch {
      await this.removePersistedActiveCall(callId, [userId]);
      return false;
    }
    const role = call.callerUserId === userId ? 'caller' : call.calleeUserId === userId ? 'callee' : null;
    if (!role) {
      await this.redis.raw.del(this.userActiveCallKey(userId));
      return false;
    }

    const restoring = this.restoringActiveSockets.get(callId) || {};
    restoring[role] = socketId;
    this.restoringActiveSockets.set(callId, restoring);
    this.activeDirectCallIdBySocket.set(socketId, callId);

    if (!restoring.caller || !restoring.callee) {
      this.logger.log(`Active call ${callId} waiting for ${role === 'caller' ? 'callee' : 'caller'} reconnect`);
      return true;
    }

    const callerSocketId = restoring.caller;
    const calleeSocketId = restoring.callee;
    if (!this.io.sockets.sockets.has(callerSocketId) || !this.io.sockets.sockets.has(calleeSocketId)) return true;

    this.peerBySocket.set(callerSocketId, calleeSocketId);
    this.peerBySocket.set(calleeSocketId, callerSocketId);
    this.activeDirectCallIdBySocket.set(callerSocketId, callId);
    this.activeDirectCallIdBySocket.set(calleeSocketId, callId);
    await this.persistActiveCall({ ...call, callerSocketId, calleeSocketId });
    this.restoringActiveSockets.delete(callId);

    this.io.to(callerSocketId).emit('peer:reconnected', {
      callId,
      oldPeerId: call.calleeSocketId,
      peerId: calleeSocketId,
      role: 'caller',
    });
    this.io.to(calleeSocketId).emit('peer:reconnected', {
      callId,
      oldPeerId: call.callerSocketId,
      peerId: callerSocketId,
      role: 'callee',
    });
    this.logger.log(`Restored active call ${callId} with fresh sockets after process reconnect`);
    return true;
  }

  private dequeueValidWaiting(): string | null {
    while (this.waitingQueue.length) {
      const id = this.waitingQueue.shift()!;
      if (this.io.sockets.sockets.get(id)) return id;
    }
    return null;
  }

  private removeFromWaiting(id: string) {
    this.waitingQueue = this.waitingQueue.filter((x) => x !== id);
  }

  private async setStatus(socketId: string, status: 'IDLE' | 'MATCHING' | 'IN_CALL') {
    await this.prisma.socketSession.upsert({
      where: { socketId },
      update: { status },
      create: { socketId, status },
    });
  }

  private async endCall(socketId: string) {
    const peer = this.peerBySocket.get(socketId);
    if (!peer) return;
    const participantUserIds = [this.userIdBySocket.get(socketId), this.userIdBySocket.get(peer)]
      .filter((id): id is string => Boolean(id));

    const directCallId = this.activeDirectCallIdBySocket.get(socketId)
      || this.activeDirectCallIdBySocket.get(peer);
    this.activeDirectCallIdBySocket.delete(socketId);
    this.activeDirectCallIdBySocket.delete(peer);
    if (directCallId) await this.callsService.markEnded(directCallId);
    if (directCallId) await this.removePersistedActiveCall(directCallId, participantUserIds);

    this.peerBySocket.delete(socketId);
    this.peerBySocket.delete(peer);

    this.io.to(peer).emit('peer:ended', { peerId: socketId });
    this.io.to(socketId).emit('peer:ended', { peerId: peer });
    for (const userId of participantUserIds) {
      this.broadcastPresence(userId);
      void this.notifyBusyWatchers(userId).catch((error) =>
        this.logger.error(`Failed busy watcher notification subject=${userId}`, error));
    }
  }

  private bindUserSocket(socketId: string, userId: string) {
    this.userIdBySocket.set(socketId, userId);
    const sockets = this.socketsByUserId.get(userId) || new Set<string>();
    sockets.add(socketId);
    this.socketsByUserId.set(userId, sockets);
    this.broadcastPresence(userId);
  }

  private unbindUserSocket(socketId: string) {
    const userId = this.userIdBySocket.get(socketId);
    if (!userId) return;

    this.userIdBySocket.delete(socketId);
    const sockets = this.socketsByUserId.get(userId);
    sockets?.delete(socketId);
    if (!sockets?.size) this.socketsByUserId.delete(userId);
    this.foregroundSockets.delete(socketId);
    this.presenceSubscriptions.delete(socketId);
    this.broadcastPresence(userId);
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

  private async haveAcceptedCurrentTerms(userIds: string[]) {
    if (process.env.ENFORCE_CURRENT_TERMS !== 'true') return true;
    const count = await this.prisma.user.count({
      where: {
        id: { in: userIds },
        termsVersion: '2026-08-05',
        termsAcceptedAt: { not: null },
      },
    });
    return count === new Set(userIds).size;
  }

  private isSocketInCall(socketId: string) {
    return this.peerBySocket.has(socketId);
  }

  private isUserInActiveCall(userId: string) {
    for (const socketId of this.socketsByUserId.get(userId) || []) {
      if (this.isSocketInCall(socketId)) return true;
    }
    return false;
  }

  private isUserInPendingDirectCall(userId: string) {
    for (const call of this.directCalls.values()) {
      if (call.callerUserId === userId || call.calleeUserId === userId) return true;
    }
    return false;
  }

  private isUserBusy(userId: string) {
    return this.isUserInActiveCall(userId) || this.isUserInPendingDirectCall(userId);
  }

  private presenceFor(userId: string) {
    const sockets = this.socketsByUserId.get(userId) || new Set<string>();
    if (this.isUserInActiveCall(userId)) return 'busy';
    if ([...sockets].some((socketId) => this.foregroundSockets.has(socketId))) return 'active';
    if (sockets.size) return 'online';
    return 'offline';
  }

  private isUserForeground(userId: string) {
    return [...(this.socketsByUserId.get(userId) || [])]
      .some((socketId) => this.io.sockets.sockets.has(socketId) && this.foregroundSockets.has(socketId));
  }

  private emitToConnectedUser(userId: string, event: string, payload: unknown) {
    for (const socketId of this.socketsByUserId.get(userId) || []) {
      if (this.io.sockets.sockets.has(socketId)) this.io.to(socketId).emit(event, payload);
    }
  }

  private broadcastPresence(userId: string) {
    const state = this.presenceFor(userId);
    for (const [socketId, subscriptions] of this.presenceSubscriptions) {
      if (subscriptions.has(userId)) this.io.to(socketId).emit('presence:update', { userId, state });
    }
  }

  private broadcastPresenceForCall(call: DirectCall) {
    this.broadcastPresence(call.callerUserId);
    this.broadcastPresence(call.calleeUserId);
  }

  @SubscribeMessage('presence:subscribe')
  async onPresenceSubscribe(
    @MessageBody() data: { userIds?: string[] },
    @ConnectedSocket() socket: Socket,
  ) {
    const viewerId = this.userIdBySocket.get(socket.id);
    if (!viewerId) return;
    const requested = [...new Set((data.userIds || []).filter((id) => typeof id === 'string'))].slice(0, 500);
    const friendships = await this.prisma.friendship.findMany({
      where: { userId: viewerId, friendId: { in: requested } },
      select: { friendId: true },
    });
    const allowed = new Set(friendships.map(({ friendId }) => friendId));
    this.presenceSubscriptions.set(socket.id, allowed);
    socket.emit('presence:snapshot', {
      users: [...allowed].map((userId) => ({ userId, state: this.presenceFor(userId) })),
    });
  }

  @SubscribeMessage('presence:state')
  onPresenceState(
    @MessageBody() data: { active?: boolean },
    @ConnectedSocket() socket: Socket,
  ) {
    const userId = this.userIdBySocket.get(socket.id);
    if (!userId) return;
    if (data.active) this.foregroundSockets.add(socket.id);
    else this.foregroundSockets.delete(socket.id);
    this.broadcastPresence(userId);
  }

  private clearDirectDeliveryTimer(callId: string) {
    const timer = this.directDeliveryTimers.get(callId);
    if (timer) clearTimeout(timer);
    this.directDeliveryTimers.delete(callId);
  }

  private markDirectCallRinging(call: DirectCall) {
    this.clearDirectDeliveryTimer(call.id);
    this.io.to(call.callerSocketId).emit('direct:ringing', { callId: call.id });
  }

  private scheduleDirectDeliveryCheck(callId: string) {
    this.clearDirectDeliveryTimer(callId);
    const timer = setTimeout(() => void this.checkDirectDelivery(callId), 4_000);
    this.directDeliveryTimers.set(callId, timer);
  }

  private async checkDirectDelivery(callId: string) {
    this.directDeliveryTimers.delete(callId);
    const call = this.directCalls.get(callId);
    if (!call) return;
    const sockets = new Set(
      [...(this.socketsByUserId.get(call.calleeUserId) || [])]
        .filter((socketId) => this.io.sockets.sockets.has(socketId)),
    );
    if (sockets.size) {
      const caller = await this.getPublicUser(call.callerUserId);
      for (const socketId of sockets) {
        this.io.to(socketId).emit('direct:incoming', { callId: call.id, from: caller });
      }
      this.markDirectCallRinging(call);
      return;
    }
    call.deliveryAttempt += 1;
    if (call.deliveryAttempt < 3) {
      this.logger.log(`direct:delivery retry=${call.deliveryAttempt + 1}/3 callId=${call.id}`);
      this.scheduleDirectDeliveryCheck(call.id);
      return;
    }

    this.directCalls.delete(call.id);
    await this.removePersistedPendingCall(call);
    this.broadcastPresenceForCall(call);
    await this.callsService.markUnavailable(call.id, call.callerUserId, call.calleeUserId);
    const caller = await this.getPublicUser(call.callerUserId);
    if (caller) {
      await this.apnsService.notifyMissedCall(call.calleeUserId, call.id, caller);
      await this.fcmService.notifyMissedCall(call.calleeUserId, call.id, caller);
    }
    await this.prisma.userOnlineWatch.upsert({
      where: { watcherId_subjectId: { watcherId: call.callerUserId, subjectId: call.calleeUserId } },
      create: { watcherId: call.callerUserId, subjectId: call.calleeUserId, callId: call.id, reason: 'OFFLINE' },
      update: { callId: call.id, reason: 'OFFLINE', createdAt: new Date() },
    });
    this.emitToConnectedUser(call.callerUserId, 'direct:unavailable', { reason: 'offline', callId: call.id });
    this.logger.log(`direct:delivery failed after 3 attempts callId=${call.id}`);
  }

  private async notifyOnlineWatchers(subjectId: string) {
    const subject = await this.getPublicUser(subjectId);
    if (!subject) return;
    const watches = await this.prisma.userOnlineWatch.findMany({ where: { subjectId, reason: 'OFFLINE' } });
    for (const watch of watches) {
      if (!(await this.areFriends(watch.watcherId, subjectId))) {
        await this.prisma.userOnlineWatch.delete({ where: { id: watch.id } });
        continue;
      }
      await Promise.all([
        this.apnsService.notifyUserOnline(watch.watcherId, subject),
        this.fcmService.notifyUserOnline(watch.watcherId, subject),
      ]);
      await this.prisma.userOnlineWatch.delete({ where: { id: watch.id } });
    }
  }

  private async notifyBusyWatchers(subjectId: string) {
    if (this.isUserBusy(subjectId)) return;
    const subject = await this.getPublicUser(subjectId);
    if (!subject) return;
    const watches = await this.prisma.userOnlineWatch.findMany({ where: { subjectId, reason: 'BUSY' } });
    for (const watch of watches) {
      const caller = await this.getPublicUser(watch.watcherId);
      if (!caller || !(await this.areFriends(watch.watcherId, subjectId))) {
        await this.prisma.userOnlineWatch.delete({ where: { id: watch.id } });
        continue;
      }
      await Promise.all([
        this.apnsService.notifyUserAvailable(watch.watcherId, subject),
        this.fcmService.notifyUserAvailable(watch.watcherId, subject),
        ...(watch.callId ? [
          this.apnsService.notifyMissedCall(subjectId, watch.callId, caller),
          this.fcmService.notifyMissedCall(subjectId, watch.callId, caller),
        ] : []),
      ]);
      await this.prisma.userOnlineWatch.delete({ where: { id: watch.id } });
    }
  }

  private getPublicUser(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, shareId: true, displayName: true, email: true, phoneLast4: true, avatarUrl: true },
    });
  }

  private async cancelDirectCallsForSocket(socketId: string) {
    for (const [callId, call] of this.directCalls) {
      if (call.callerSocketId !== socketId && !this.socketsByUserId.get(call.calleeUserId)?.has(socketId)) {
        continue;
      }

      if (call.callerSocketId !== socketId) {
        const otherConnectedCalleeSocket = [...(this.socketsByUserId.get(call.calleeUserId) || [])]
          .some((candidate) => candidate !== socketId && this.io.sockets.sockets.has(candidate));
        if (otherConnectedCalleeSocket) {
          this.logger.log(`Preserved ringing direct call ${callId}; callee still has a connected socket`);
          continue;
        }

        // A suspended mobile client can lose Socket.IO immediately before or
        // while PushKit/FCM wakes it. Do not classify that transport loss as a
        // completed unanswered call. Keep the call alive for the same three
        // delivery attempts used when the callee was offline from the start.
        call.deliveryAttempt = 0;
        this.scheduleDirectDeliveryCheck(callId);
        this.logger.log(`Preserved ringing direct call ${callId}; callee disconnected, delivery retries armed`);
        continue;
      }

      this.logger.log(
        `Cancelling ringing direct call ${callId} during socket cleanup socket=${socketId} role=${call.callerSocketId === socketId ? 'caller' : 'callee'}`,
      );
      this.directCalls.delete(callId);
      await this.removePersistedPendingCall(call);
      this.broadcastPresenceForCall(call);
      this.clearDirectDeliveryTimer(callId);
      if (call.callerSocketId === socketId) {
        await this.callsService.markCallerCancelled(call.id, call.callerUserId, call.calleeUserId);
        await this.apnsService.notifyCallCancelled(call.calleeUserId, call.id);
        await this.fcmService.notifyCallCancelled(call.calleeUserId, call.id);
        const caller = await this.getPublicUser(call.callerUserId);
        if (caller) {
          await this.apnsService.notifyMissedCall(call.calleeUserId, call.id, caller);
          await this.fcmService.notifyMissedCall(call.calleeUserId, call.id, caller);
        }
      } else {
        await this.callsService.markUnavailable(call.id, call.callerUserId, call.calleeUserId);
      }
      this.io.to(call.callerSocketId).emit('direct:cancelled', { callId });
      for (const calleeSocketId of this.socketsByUserId.get(call.calleeUserId) || []) {
        this.io.to(calleeSocketId).emit('direct:cancelled', { callId });
      }
      void this.notifyBusyWatchers(call.callerUserId);
      void this.notifyBusyWatchers(call.calleeUserId);
    }
  }

  @SubscribeMessage('join')
  async onJoin(@ConnectedSocket() socket: Socket) {
    // если он уже в очереди — не плодим клоны
    this.removeFromWaiting(socket.id);

    // если был в звонке — завершаем
    await this.endCall(socket.id);

    // пытаемся найти пару
    const other = this.dequeueValidWaiting();

    if (!other || other === socket.id) {
      this.waitingQueue.push(socket.id);
      await this.setStatus(socket.id, 'MATCHING');
      socket.emit('match:waiting');
      return;
    }

    // матч
    this.peerBySocket.set(socket.id, other);
    this.peerBySocket.set(other, socket.id);

    await this.setStatus(socket.id, 'IN_CALL');
    await this.setStatus(other, 'IN_CALL');

    // сообщаем обоим
    socket.emit('match:found', { peerId: other, role: 'caller' });
    this.io.to(other).emit('match:found', { peerId: socket.id, role: 'callee' });
  }

  @SubscribeMessage('next')
  async onNext(@ConnectedSocket() socket: Socket) {
    // разрываем текущий звонок
    const peer = this.peerBySocket.get(socket.id);
    await this.endCall(socket.id);

    if (peer) await this.setStatus(peer, 'IDLE');
    await this.setStatus(socket.id, 'IDLE');

    // и снова в матчинг
    await this.onJoin(socket);
  }

  @SubscribeMessage('signal')
  async onSignal(
    @MessageBody() data: { to: string; payload: SignalPayload },
    @ConnectedSocket() socket: Socket,
  ) {
    // базовая защита: можно слать сигнал только текущему peer
    const peer = this.peerBySocket.get(socket.id);
    if (!peer || peer !== data.to) return;

    socket.to(data.to).emit('signal', { from: socket.id, payload: data.payload });
    if (data.payload.type === 'hangup') {
      await this.endCall(socket.id);
      await this.setStatus(socket.id, 'IDLE');
      await this.setStatus(peer, 'IDLE');
    }
  }

  @SubscribeMessage('direct:call')
  async onDirectCall(
    @MessageBody() data: { friendId?: string },
    @ConnectedSocket() socket: Socket,
  ) {
    const callerUserId = this.userIdBySocket.get(socket.id);
    const friendId = data.friendId;
    if (!callerUserId || !friendId || callerUserId === friendId) {
      socket.emit('direct:unavailable', { reason: 'unauthorized' });
      return;
    }

    if (!(await this.areFriends(callerUserId, friendId))) {
      socket.emit('direct:unavailable', { reason: 'not_friends' });
      return;
    }
    if (!(await this.haveAcceptedCurrentTerms([callerUserId, friendId]))) {
      socket.emit('direct:unavailable', { reason: 'terms_required' });
      return;
    }

    const caller = await this.getPublicUser(callerUserId);

    if (this.isUserBusy(callerUserId)) {
      socket.emit('direct:unavailable', { reason: 'busy' });
      return;
    }

    if (this.isUserBusy(friendId)) {
      const callId = randomUUID();
      await this.callsService.markBusy(callId, callerUserId, friendId);
      await this.prisma.userOnlineWatch.upsert({
        where: { watcherId_subjectId: { watcherId: callerUserId, subjectId: friendId } },
        create: { watcherId: callerUserId, subjectId: friendId, callId, reason: 'BUSY' },
        update: { callId, reason: 'BUSY', createdAt: new Date() },
      });
      socket.emit('direct:unavailable', { reason: 'busy' });
      return;
    }

    const calleeSockets = new Set(
      [...(this.socketsByUserId.get(friendId) || [])]
        .filter((socketId) => this.io.sockets.sockets.has(socketId)),
    );
    const voipTokenCount = await this.prisma.iosVoipPushToken.count({ where: { userId: friendId } });
    const androidTokenCount = await this.fcmService.countTokens(friendId);
    this.logger.log(
      `direct:call caller=${callerUserId} friend=${friendId} onlineSockets=${calleeSockets.size} voipTokens=${voipTokenCount} androidTokens=${androidTokenCount}`,
    );
    this.removeFromWaiting(socket.id);
    await this.endCall(socket.id);

    const call: DirectCall = {
      id: randomUUID(),
      callerSocketId: socket.id,
      callerUserId,
      calleeUserId: friendId,
      deliveryAttempt: 0,
    };
    this.directCalls.set(call.id, call);
    await this.persistPendingCall(call);
    this.broadcastPresenceForCall(call);
    await this.callsService.startDirectCall(call.id, callerUserId, friendId);
    this.logger.log(`direct:call created callId=${call.id} callerSocket=${socket.id}`);

    socket.emit('direct:outgoing', { callId: call.id, friendId });
    if (caller && !this.isUserForeground(friendId)) {
      await this.apnsService.notifyIncomingCall(friendId, call.id, caller);
      await this.fcmService.notifyIncomingCall(friendId, call.id, caller);
    }
    for (const calleeSocketId of calleeSockets) {
      this.io.to(calleeSocketId).emit('direct:incoming', {
        callId: call.id,
        from: caller,
      });
    }
    if (calleeSockets.size) this.markDirectCallRinging(call);
    else this.scheduleDirectDeliveryCheck(call.id);
  }

  @SubscribeMessage('direct:accept')
  async onDirectAccept(
    @MessageBody() data: { callId?: string },
    @ConnectedSocket() socket: Socket,
  ) {
    const userId = this.userIdBySocket.get(socket.id);
    const call = data.callId ? this.directCalls.get(data.callId) : null;
    if (!userId || !call || call.calleeUserId !== userId) {
      this.logger.warn(`direct:accept rejected callId=${data.callId || 'missing'} socket=${socket.id} authenticated=${Boolean(userId)} pending=${Boolean(call)}`);
      return;
    }
    this.logger.log(`direct:accept callId=${call.id} calleeSocket=${socket.id} callerSocket=${call.callerSocketId}`);
    if (!this.io.sockets.sockets.get(call.callerSocketId)) {
      this.directCalls.delete(call.id);
      await this.removePersistedPendingCall(call);
      this.broadcastPresenceForCall(call);
      this.clearDirectDeliveryTimer(call.id);
      await this.callsService.markUnavailable(call.id, call.callerUserId, call.calleeUserId);
      socket.emit('direct:cancelled', { callId: call.id });
      return;
    }

    this.directCalls.delete(call.id);
    await this.removePersistedPendingCall(call);
    this.broadcastPresenceForCall(call);
    this.clearDirectDeliveryTimer(call.id);
    await this.callsService.markAnswered(call.id, call.callerUserId, call.calleeUserId);
    this.removeFromWaiting(socket.id);
    this.removeFromWaiting(call.callerSocketId);
    await this.endCall(socket.id);
    await this.endCall(call.callerSocketId);

    this.peerBySocket.set(call.callerSocketId, socket.id);
    this.peerBySocket.set(socket.id, call.callerSocketId);
    this.activeDirectCallIdBySocket.set(call.callerSocketId, call.id);
    this.activeDirectCallIdBySocket.set(socket.id, call.id);
    await this.persistActiveCall({
      id: call.id,
      callerUserId: call.callerUserId,
      calleeUserId: call.calleeUserId,
      callerSocketId: call.callerSocketId,
      calleeSocketId: socket.id,
    });
    this.broadcastPresenceForCall(call);
    await this.setStatus(call.callerSocketId, 'IN_CALL');
    await this.setStatus(socket.id, 'IN_CALL');

    this.io.to(call.callerSocketId).emit('direct:accepted', { callId: call.id, peerId: socket.id });
    this.io.to(call.callerSocketId).emit('match:found', { peerId: socket.id, role: 'caller', direct: true });
    socket.emit('match:found', { peerId: call.callerSocketId, role: 'callee', direct: true });

    for (const calleeSocketId of this.socketsByUserId.get(call.calleeUserId) || []) {
      if (calleeSocketId !== socket.id) {
        this.io.to(calleeSocketId).emit('direct:cancelled', {
          callId: call.id,
          reason: 'accepted_elsewhere',
        });
      }
    }
  }

  @SubscribeMessage('direct:end')
  async onDirectEnd(
    @MessageBody() data: { callId?: string },
    @ConnectedSocket() socket: Socket,
  ) {
    const peerSocketId = this.peerBySocket.get(socket.id);
    const activeCallId = this.activeDirectCallIdBySocket.get(socket.id);
    if (!peerSocketId || !activeCallId || activeCallId !== data.callId) {
      this.logger.warn(`direct:end ignored callId=${data.callId || 'missing'} socket=${socket.id} activeCallId=${activeCallId || 'none'}`);
      return;
    }
    this.logger.log(`direct:end callId=${activeCallId} socket=${socket.id} peer=${peerSocketId}`);
    await this.endCall(socket.id);
    await this.setStatus(socket.id, 'IDLE');
    await this.setStatus(peerSocketId, 'IDLE');
  }

  @SubscribeMessage('direct:decline')
  async onDirectDecline(
    @MessageBody() data: { callId?: string },
    @ConnectedSocket() socket: Socket,
  ) {
    const userId = this.userIdBySocket.get(socket.id);
    const call = data.callId ? this.directCalls.get(data.callId) : null;
    if (!userId || !call || call.calleeUserId !== userId) return;

    this.directCalls.delete(call.id);
    await this.removePersistedPendingCall(call);
    this.broadcastPresenceForCall(call);
    this.clearDirectDeliveryTimer(call.id);
    await this.callsService.markDeclined(call.id, call.callerUserId, call.calleeUserId);
    this.io.to(call.callerSocketId).emit('direct:declined', { callId: call.id });
    void this.notifyBusyWatchers(call.callerUserId);
    void this.notifyBusyWatchers(call.calleeUserId);
    for (const calleeSocketId of this.socketsByUserId.get(call.calleeUserId) || []) {
      if (calleeSocketId !== socket.id) {
        this.io.to(calleeSocketId).emit('direct:cancelled', {
          callId: call.id,
          reason: 'declined_elsewhere',
        });
      }
    }
  }

  @SubscribeMessage('direct:cancel')
  async onDirectCancel(
    @MessageBody() data: { callId?: string },
    @ConnectedSocket() socket: Socket,
  ) {
    const callerUserId = this.userIdBySocket.get(socket.id);
    const call = data.callId ? this.directCalls.get(data.callId) : null;
    // A short reconnect changes Socket.IO's socket id. The call still belongs
    // to the authenticated caller and must remain cancellable from the new
    // connection, otherwise the callee can keep ringing until timeout.
    if (!callerUserId || !call || call.callerUserId !== callerUserId) return;

    this.directCalls.delete(call.id);
    await this.removePersistedPendingCall(call);
    this.broadcastPresenceForCall(call);
    this.clearDirectDeliveryTimer(call.id);
    await this.callsService.markCallerCancelled(call.id, call.callerUserId, call.calleeUserId);
    void this.notifyBusyWatchers(call.callerUserId);
    void this.notifyBusyWatchers(call.calleeUserId);
    await this.apnsService.notifyCallCancelled(call.calleeUserId, call.id);
    await this.fcmService.notifyCallCancelled(call.calleeUserId, call.id);
    const caller = await this.getPublicUser(call.callerUserId);
    if (caller) {
      await this.apnsService.notifyMissedCall(call.calleeUserId, call.id, caller);
      await this.fcmService.notifyMissedCall(call.calleeUserId, call.id, caller);
    }
    for (const calleeSocketId of this.socketsByUserId.get(call.calleeUserId) || []) {
      this.io.to(calleeSocketId).emit('direct:cancelled', { callId: call.id });
    }
  }

  // Socket.IO lifecycle
  async handleConnection(socket: Socket) {
    console.log('[ws] connected', socket.id);
    const pendingCleanup = this.disconnectCleanupTimers.get(socket.id);
    if (pendingCleanup) {
      clearTimeout(pendingCleanup);
      this.disconnectCleanupTimers.delete(socket.id);
    }
    const userId = await this.sessionService.getUserIdFromCookieHeader(socket.handshake.headers.cookie);
    let resumedActiveCall = false;
    if (userId) {
      const wasOffline = !(this.socketsByUserId.get(userId)?.size);
      resumedActiveCall = this.rebindDisconnectedCallSocket(socket.id, userId);
      if (!resumedActiveCall) this.bindUserSocket(socket.id, userId);
      if (!resumedActiveCall) resumedActiveCall = await this.restorePersistedActiveCall(socket.id, userId);
      this.rebindPendingOutgoingCalls(socket.id, userId);
      await this.restorePersistedPendingCall(socket, userId);
      await this.emitPendingDirectCalls(socket, userId);
      if (wasOffline) void this.notifyOnlineWatchers(userId).catch((error) => {
        this.logger.error(`Failed online watcher notification subject=${userId}`, error);
      });
    }
    const recoveredActiveCall = socket.recovered && this.peerBySocket.has(socket.id);
    if (!recoveredActiveCall && !resumedActiveCall) {
      await this.setStatus(socket.id, 'IDLE');
    } else {
      this.logger.log(`Recovered socket ${socket.id} without ending its active call`);
      await this.setStatus(socket.id, 'IN_CALL');
    }
    socket.emit('ready', {
      socketId: socket.id,
      authenticated: Boolean(userId),
      iceServers: userId ? this.getIceServers() : [],
      activeCallId: this.activeDirectCallIdBySocket.get(socket.id) || null,
    });
  }

  async handleDisconnect(socket: Socket) {
    console.log('[ws] disconnected', socket.id);
    if (this.disconnectCleanupTimers.has(socket.id)) return;
    for (const [callId, call] of this.directCalls) {
      if (call.callerSocketId !== socket.id && this.socketsByUserId.get(call.calleeUserId)?.has(socket.id)) {
        call.deliveryAttempt = 0;
        this.scheduleDirectDeliveryCheck(callId);
        this.logger.log(`direct:delivery armed after callee socket disconnect callId=${callId}`);
      }
    }
    const timer = setTimeout(() => {
      this.disconnectCleanupTimers.delete(socket.id);
      void this.finalizeDisconnectedSocket(socket.id).catch((error) => {
        this.logger.error(`Failed delayed disconnect cleanup for ${socket.id}`, error);
      });
    }, 32_000);
    this.disconnectCleanupTimers.set(socket.id, timer);
  }

  private async finalizeDisconnectedSocket(socketId: string) {
    if (this.io.sockets.sockets.has(socketId)) return;
    this.removeFromWaiting(socketId);
    await this.cancelDirectCallsForSocket(socketId);
    await this.endCall(socketId);
    this.unbindUserSocket(socketId);
    await this.prisma.socketSession.deleteMany({ where: { socketId } });
  }

  private rebindDisconnectedCallSocket(newSocketId: string, userId: string): boolean {
    const oldSocketId = [...(this.socketsByUserId.get(userId) || [])].find((candidate) =>
      candidate !== newSocketId
      && this.peerBySocket.has(candidate)
      && !this.io.sockets.sockets.has(candidate),
    );
    if (!oldSocketId) return false;
    const peerSocketId = this.peerBySocket.get(oldSocketId);
    if (!peerSocketId) return false;

    const pendingCleanup = this.disconnectCleanupTimers.get(oldSocketId);
    if (pendingCleanup) clearTimeout(pendingCleanup);
    this.disconnectCleanupTimers.delete(oldSocketId);

    this.peerBySocket.delete(oldSocketId);
    this.peerBySocket.set(newSocketId, peerSocketId);
    this.peerBySocket.set(peerSocketId, newSocketId);

    const callId = this.activeDirectCallIdBySocket.get(oldSocketId);
    this.activeDirectCallIdBySocket.delete(oldSocketId);
    if (callId) {
      this.activeDirectCallIdBySocket.set(newSocketId, callId);
      const call = this.directCalls.get(callId);
      if (call?.callerSocketId === oldSocketId) call.callerSocketId = newSocketId;
      const persisted = this.redis.raw.get(this.activeCallKey(callId));
      void persisted.then((raw) => {
        if (!raw) return;
        const active = JSON.parse(raw) as PersistedActiveCall;
        active.callerSocketId = active.callerUserId === userId ? newSocketId : peerSocketId;
        active.calleeSocketId = active.calleeUserId === userId ? newSocketId : peerSocketId;
        return this.persistActiveCall(active);
      }).catch((error) => this.logger.error(`Failed persisting rebound call ${callId}`, error));
    }

    this.unbindUserSocket(oldSocketId);
    this.bindUserSocket(newSocketId, userId);
    this.io.to(peerSocketId).emit('peer:reconnected', {
      oldPeerId: oldSocketId,
      peerId: newSocketId,
    });
    this.logger.log(`Rebound active call socket ${oldSocketId} -> ${newSocketId}`);
    return true;
  }

  private rebindPendingOutgoingCalls(newSocketId: string, userId: string) {
    for (const call of this.directCalls.values()) {
      if (call.callerUserId !== userId || call.callerSocketId === newSocketId) continue;
      if (this.io.sockets.sockets.has(call.callerSocketId)) continue;
      this.logger.log(`Rebound ringing direct call ${call.id} caller ${call.callerSocketId} -> ${newSocketId}`);
      call.callerSocketId = newSocketId;
    }
  }

  private async emitPendingDirectCalls(socket: Socket, userId: string) {
    for (const call of this.directCalls.values()) {
      if (call.calleeUserId !== userId) continue;
      const caller = await this.getPublicUser(call.callerUserId);
      socket.emit('direct:incoming', {
        callId: call.id,
        from: caller,
      });
      this.markDirectCallRinging(call);
    }
  }

  private getIceServers() {
    const servers: Array<{ urls: string[]; username?: string; credential?: string }> = [
      { urls: ['stun:stun.l.google.com:19302', 'stun:global.stun.twilio.com:3478'] },
    ];
    const host = process.env.TURN_SERVER_NAME;
    const username = process.env.TURN_USERNAME;
    const credential = process.env.TURN_PASSWORD;
    const port = process.env.TURN_PORT || '3478';
    if (host && username && credential) {
      servers.push({
        urls: [`turn:${host}:${port}?transport=udp`, `turn:${host}:${port}?transport=tcp`],
        username,
        credential,
      });
    }
    return servers;
  }
}
