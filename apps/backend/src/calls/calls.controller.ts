import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { SessionService } from '../auth/session.service';
import { CallsService } from './calls.service';

@Controller('api/calls')
export class CallsController {
  constructor(
    private callsService: CallsService,
    private sessionService: SessionService,
  ) {}

  @Get()
  async listCalls(@Query('limit') limit: string | undefined, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.callsService.listForUser(userId, Number(limit || 50));
  }
}
