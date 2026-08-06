import { Body, Controller, Get, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { AdminService } from './admin.service';

@Controller('api/admin')
export class AdminController {
  constructor(private admin: AdminService) {}

  @Post('login')
  login(@Body('login') login: string, @Body('password') password: string, @Res({ passthrough: true }) res: Response) {
    const token = this.admin.login(login || '', password || '');
    res.cookie('whoisit_admin', token, { httpOnly: true, secure: true, sameSite: 'strict', maxAge: 12 * 60 * 60 * 1000, path: '/' });
    return { ok: true };
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('whoisit_admin', { path: '/' });
    return { ok: true };
  }

  @Get('reports')
  reports(@Req() req: Request) {
    this.admin.assertSession(req.headers.cookie);
    return this.admin.listReports();
  }

  @Patch('reports/:id')
  update(@Param('id') id: string, @Body('status') status: 'OPEN' | 'REVIEWED' | 'DISMISSED', @Req() req: Request) {
    this.admin.assertSession(req.headers.cookie);
    return this.admin.updateReport(id, status);
  }

  @Get('support-requests')
  supportRequests(@Req() req: Request) {
    this.admin.assertSession(req.headers.cookie);
    return this.admin.listSupportRequests();
  }

  @Patch('support-requests/:id')
  updateSupportRequest(@Param('id') id: string, @Body('status') status: 'OPEN' | 'RESOLVED', @Req() req: Request) {
    this.admin.assertSession(req.headers.cookie);
    return this.admin.updateSupportRequest(id, status);
  }
}
