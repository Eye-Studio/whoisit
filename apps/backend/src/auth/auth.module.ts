import { Module } from '@nestjs/common';
import { ApiUserController, AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  PhoneVerificationController,
  TelegramWebhookController,
} from './phone-verification.controller';
import { PhoneVerificationService } from './phone-verification.service';
import { SessionService } from './session.service';

@Module({
  controllers: [
    AuthController,
    ApiUserController,
    PhoneVerificationController,
    TelegramWebhookController,
  ],
  providers: [AuthService, SessionService, PhoneVerificationService],
  exports: [SessionService],
})
export class AuthModule {}
