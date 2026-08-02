import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaModule } from '../prisma/prisma.module';
import { FriendsController } from './friends.controller';
import { FriendsService } from './friends.service';
import { ProfilePreviewController } from './profile-preview.controller';

@Module({
  imports: [AuthModule, PrismaModule, NotificationsModule],
  controllers: [FriendsController, ProfilePreviewController],
  providers: [FriendsService],
})
export class FriendsModule {}
