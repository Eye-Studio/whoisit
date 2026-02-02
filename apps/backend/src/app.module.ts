import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SignalingModule } from './signaling/signaling.module';

@Module({
  imports: [PrismaModule, SignalingModule],
})
export class AppModule {}