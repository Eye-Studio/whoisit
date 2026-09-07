import { Body, Controller, Delete, Post, Req, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { SessionService } from '../auth/session.service';
import { ApnsService } from './apns.service';
import { FcmService } from './fcm.service';

@Controller('api/notifications')
export class NotificationsController {
  constructor(
    private sessionService: SessionService,
    private apnsService: ApnsService,
    private fcmService: FcmService,
  ) {}

  @Post('ios-token')
  async registerIosToken(
    @Body('token') token: string | undefined,
    @Body('environment') environment: string | undefined,
    @Body('bundleId') bundleId: string | undefined,
    @Req() req: Request,
  ) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.apnsService.registerToken(userId, token || '', environment || 'production', bundleId);
  }

  @Delete('ios-token')
  async unregisterIosToken(@Body('token') token: string | undefined, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.apnsService.unregisterToken(userId, token || '');
  }

  @Post('ios-voip-token')
  async registerIosVoipToken(
    @Body('token') token: string | undefined,
    @Body('environment') environment: string | undefined,
    @Body('bundleId') bundleId: string | undefined,
    @Req() req: Request,
  ) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.apnsService.registerVoipToken(userId, token || '', environment || 'production', bundleId);
  }

  @Delete('ios-voip-token')
  async unregisterIosVoipToken(@Body('token') token: string | undefined, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.apnsService.unregisterVoipToken(userId, token || '');
  }

  @Post('android-token')
  async registerAndroidToken(@Body('token') token: string | undefined, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.fcmService.registerToken(userId, token || '');
  }

  @Delete('android-token')
  async unregisterAndroidToken(@Body('token') token: string | undefined, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.fcmService.unregisterToken(userId, token || '');
  }
}
