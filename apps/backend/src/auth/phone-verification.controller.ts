import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { SessionService } from './session.service';
import { PhoneVerificationService } from './phone-verification.service';

@Controller('api/phone-verification')
export class PhoneVerificationController {
  constructor(
    private sessionService: SessionService,
    private phoneVerificationService: PhoneVerificationService,
  ) {}

  @Post('start')
  async start(@Req() req: Request, @Body('phoneNumber') phoneNumber: string) {
    const userId = await this.sessionService.getUserId(req);
    if (!phoneNumber) throw new BadRequestException('Missing phoneNumber');
    return this.phoneVerificationService.start(userId, phoneNumber);
  }

  @Get(':token')
  async status(@Req() req: Request, @Param('token') token: string) {
    const userId = await this.sessionService.getUserId(req);
    return this.phoneVerificationService.getStatus(userId, token);
  }

  @Post('session')
  async createSession(@Body('token') token: string, @Res({ passthrough: true }) res: Response) {
    if (!token) throw new BadRequestException('Missing token');
    const userId = await this.phoneVerificationService.createSessionForVerifiedPhone(token);
    const sid = await this.sessionService.createSession(res, userId);
    return {
      sid,
      cookieName: this.sessionService.getCookieName(),
    };
  }
}

@Controller('telegram')
export class TelegramWebhookController {
  constructor(private phoneVerificationService: PhoneVerificationService) {}

  @Post('webhook')
  async webhook(
    @Headers('x-telegram-bot-api-secret-token') secretToken: string | undefined,
    @Body() update: any,
  ) {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (expectedSecret && secretToken !== expectedSecret) throw new UnauthorizedException();
    return this.phoneVerificationService.handleTelegramUpdate(update);
  }
}
