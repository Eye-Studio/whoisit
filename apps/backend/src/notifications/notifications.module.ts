import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ApnsService } from './apns.service';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [NotificationsController],
  providers: [ApnsService],
  exports: [ApnsService],
})
export class NotificationsModule {}
