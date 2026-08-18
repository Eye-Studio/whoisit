import { BadRequestException, Controller, Get, Param, Query, Req, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { SessionService } from '../auth/session.service';
import { CallsService } from './calls.service';

@Controller('api/calls')
export class CallsController {
  constructor(
    private callsService: CallsService,
    private sessionService: SessionService,
  ) {}

  @Get(':callId/status')
  async callStatus(@Param('callId') callId: string, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.callsService.statusForUser(callId, userId);
  }

  @Get()
  async listCalls(
    @Query('limit') limit: string | undefined,
    @Query('before') before: string | undefined,
    @Query('since') since: string | undefined,
    @Req() req: Request,
  ) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    const parsedLimit = Number(limit || 50);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
      throw new BadRequestException('limit must be a positive number');
    }
    const parseDate = (value: string | undefined, name: string) => {
      if (!value) return undefined;
      const parsed = new Date(value);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`${name} must be an ISO date`);
      return parsed;
    };
    return this.callsService.listForUser(
      userId,
      Math.floor(parsedLimit),
      parseDate(before, 'before'),
      parseDate(since, 'since'),
    );
  }
}
