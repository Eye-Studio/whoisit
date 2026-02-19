import { Module } from '@nestjs/common';
import { ApiUserController, AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

@Module({
  controllers: [AuthController, ApiUserController],
  providers: [AuthService, SessionService],
  exports: [SessionService],
})
export class AuthModule {}
