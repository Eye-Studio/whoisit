import { Body, Controller, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { SessionService } from '../auth/session.service';
import { SupportService } from './support.service';

@Controller('api/support')
export class SupportController {
  constructor(
    private support: SupportService,
    private sessions: SessionService,
  ) {}

  @Post()
  async create(
    @Body('email') email: string,
    @Body('subject') subject: string,
    @Body('message') message: string,
    @Body('website') website: string,
    @Req() req: Request,
  ) {
    const userId = await this.sessions.getUserId(req);
    return this.support.create({ userId, email, subject, message, website });
  }
}
