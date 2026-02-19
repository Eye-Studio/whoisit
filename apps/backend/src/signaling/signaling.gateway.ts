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
import { PrismaService } from '../prisma/prisma.service';

type SignalPayload =
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; candidate: RTCIceCandidateInit }
  | { type: 'hangup' };

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN || true,
    credentials: true,
  },
})
export class SignalingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  private io!: Server;

  // очередь ожидания: первый пришёл — первый получил собеседника
  private waitingQueue: string[] = [];

  // пары: socketId -> peerSocketId
  private peerBySocket = new Map<string, string>();

  constructor(private prisma: PrismaService) {}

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

  private endCall(socketId: string) {
    const peer = this.peerBySocket.get(socketId);
    if (peer) {
      this.peerBySocket.delete(socketId);
      this.peerBySocket.delete(peer);

      this.io.to(peer).emit('peer:ended');
    }
    this.io.to(socketId).emit('peer:ended');
  }

  @SubscribeMessage('join')
  async onJoin(@ConnectedSocket() socket: Socket) {
    // если он уже в очереди — не плодим клоны
    this.removeFromWaiting(socket.id);

    // если был в звонке — завершаем
    this.endCall(socket.id);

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
    this.endCall(socket.id);

    if (peer) await this.setStatus(peer, 'IDLE');
    await this.setStatus(socket.id, 'IDLE');

    // и снова в матчинг
    await this.onJoin(socket);
  }

  @SubscribeMessage('signal')
  onSignal(
    @MessageBody() data: { to: string; payload: SignalPayload },
    @ConnectedSocket() socket: Socket,
  ) {
    // базовая защита: можно слать сигнал только текущему peer
    const peer = this.peerBySocket.get(socket.id);
    if (!peer || peer !== data.to) return;

    socket.to(data.to).emit('signal', { from: socket.id, payload: data.payload });
  }

  // Socket.IO lifecycle
  async handleConnection(socket: Socket) {
    console.log('[ws] connected', socket.id);
    await this.setStatus(socket.id, 'IDLE');
    socket.emit('ready', { socketId: socket.id });
  }

  async handleDisconnect(socket: Socket) {
    console.log('[ws] disconnected', socket.id);
    this.removeFromWaiting(socket.id);
    this.endCall(socket.id);
    await this.prisma.socketSession.deleteMany({ where: { socketId: socket.id } });
  }
}
