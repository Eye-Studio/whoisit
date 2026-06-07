import { Body, Controller, Get, Param, Post, Req, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { SessionService } from '../auth/session.service';
import { FriendsService } from './friends.service';

@Controller('api')
export class FriendsController {
  constructor(
    private friendsService: FriendsService,
    private sessionService: SessionService,
  ) {}

  @Get('profiles/:shareId')
  async getPublicProfile(@Param('shareId') shareId: string, @Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.getPublicProfile(userId, shareId);
  }

  @Post('profiles/:shareId/friend-request')
  async sendFriendRequest(@Param('shareId') shareId: string, @Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.sendFriendRequest(userId, shareId);
  }

  @Get('friends')
  async listFriends(@Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.listFriends(userId);
  }

  @Get('friend-requests')
  async listIncomingRequests(@Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.listIncomingRequests(userId);
  }

  @Post('contacts/lookup')
  async lookupContacts(@Body('phoneNumbers') phoneNumbers: string[] | undefined, @Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.lookupContacts(userId, Array.isArray(phoneNumbers) ? phoneNumbers : []);
  }

  @Post('friend-requests/:id/approve')
  async approve(@Param('id') id: string, @Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.acceptFriendRequest(userId, id);
  }

  @Post('friend-requests/:id/reject')
  async reject(@Param('id') id: string, @Req() req: Request) {
    const userId = await this.requireUserId(req);
    return this.friendsService.rejectFriendRequest(userId, id);
  }

  private async requireUserId(req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return userId;
  }
}
