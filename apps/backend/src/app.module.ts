import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SignalingModule } from './signaling/signaling.module';
import { AuthModule } from './auth/auth.module';
import { RedisModule } from './redis/redis.module';
import { FriendsModule } from './friends/friends.module';

@Module({
  imports: [PrismaModule, SignalingModule, AuthModule, RedisModule, FriendsModule],
})
export class AppModule {}
