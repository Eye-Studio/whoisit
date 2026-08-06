import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SignalingModule } from './signaling/signaling.module';
import { AuthModule } from './auth/auth.module';
import { RedisModule } from './redis/redis.module';
import { FriendsModule } from './friends/friends.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CallsModule } from './calls/calls.module';
import { AdminModule } from './admin/admin.module';
import { SupportModule } from './support/support.module';

@Module({
  imports: [PrismaModule, SignalingModule, AuthModule, RedisModule, FriendsModule, NotificationsModule, CallsModule, AdminModule, SupportModule],
})
export class AppModule {}
