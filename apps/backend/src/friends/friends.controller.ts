import { Body, Controller, Get, Param, Patch, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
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

  @Patch('friends/location-sharing')
  async setLocationSharing(@Body('enabled') enabled: boolean, @Req() req: Request) {
    return this.friendsService.setLocationSharing(await this.requireUserId(req), enabled === true);
  }

  @Patch('friends/location-precision')
  async setLocationPrecision(@Body('enabled') enabled: boolean, @Req() req: Request) {
    return this.friendsService.setLocationPrecision(await this.requireUserId(req), enabled === true);
  }

  @Patch('friends/location-visibility')
  async setLocationVisibility(
    @Body('visibility') visibility: string,
    @Body('friendIds') friendIds: string[] | undefined,
    @Req() req: Request,
  ) {
    return this.friendsService.setLocationVisibility(
      await this.requireUserId(req),
      visibility,
      Array.isArray(friendIds) ? friendIds : [],
    );
  }

  @Patch('friends/location')
  async updateLocation(
    @Body('latitude') latitude: number,
    @Body('longitude') longitude: number,
    @Body('accuracy') accuracy: number | undefined,
    @Req() req: Request,
  ) {
    return this.friendsService.updateLocation(await this.requireUserId(req), latitude, longitude, accuracy);
  }

  @Get('friends/nearby')
  async nearby(
    @Query('latitude') latitude: string,
    @Query('longitude') longitude: string,
    @Req() req: Request,
  ) {
    return this.friendsService.listNearbyFriends(
      await this.requireUserId(req),
      Number(latitude),
      Number(longitude),
    );
  }

  @Post('friends/:id/remove')
  async removeFriend(@Param('id') id: string, @Req() req: Request) {
    return this.friendsService.removeFriend(await this.requireUserId(req), id);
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

  @Post('friend-requests/:id/cancel')
  async cancel(@Param('id') id: string, @Req() req: Request) {
    return this.friendsService.cancelFriendRequest(await this.requireUserId(req), id);
  }

  @Post('profiles/:shareId/block')
  async block(@Param('shareId') shareId: string, @Req() req: Request) {
    return this.friendsService.blockUser(await this.requireUserId(req), shareId);
  }

  @Post('blocked-users/:id/unblock')
  async unblock(@Param('id') id: string, @Req() req: Request) {
    return this.friendsService.unblockUser(await this.requireUserId(req), id);
  }

  @Get('blocked-users')
  async blocked(@Req() req: Request) {
    return this.friendsService.listBlockedUsers(await this.requireUserId(req));
  }

  @Post('profiles/:shareId/report')
  async report(
    @Param('shareId') shareId: string,
    @Body('reason') reason: string | undefined,
    @Body('details') details: string | undefined,
    @Req() req: Request,
  ) {
    return this.friendsService.reportUser(await this.requireUserId(req), shareId, reason || '', details);
  }

  private async requireUserId(req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return userId;
  }
}
