import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CallsModule } from '../calls/calls.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SignalingGateway } from './signaling.gateway';

@Module({
  imports: [AuthModule, NotificationsModule, CallsModule],
  providers: [SignalingGateway],
})
export class SignalingModule {}
