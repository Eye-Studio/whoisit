import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SignalingModule } from './signaling/signaling.module';
import { AuthModule } from './auth/auth.module';
import { RedisModule } from './redis/redis.module';
import { FriendsModule } from './friends/friends.module';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [PrismaModule, SignalingModule, AuthModule, RedisModule, FriendsModule, NotificationsModule],
})
export class AppModule {}
