import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { getProviderName } from './auth.providers';
import { SessionService } from './session.service';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private sessionService: SessionService,
  ) {}

  @Get(':provider')
  async auth(
    @Param('provider') providerParam: string,
    @Query() query: any,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const provider = getProviderName(providerParam);
    if (!provider) throw new BadRequestException('Unknown provider');

    if (query.error) {
      return res.status(400).json({ error: query.error, description: query.error_description });
    }

    const code = query.code as string | undefined;
    if (!code) {
      const currentUserId = await this.sessionService.getUserId(req);
      const state = this.authService.buildState(currentUserId || undefined);
      if (provider === 'vk') {
        const pkce = this.authService.createVkPkce();
        res.setHeader('Set-Cookie', this.authService.buildVkPkceCookie(pkce.verifier));
        const url = this.authService.getAuthUrl(provider, state, pkce.challenge);
        return res.redirect(url);
      }
      const url = this.authService.getAuthUrl(provider, state);
      return res.redirect(url);
    }

    const vkVerifier = this.authService.getVkPkceVerifier(req.headers.cookie);
    const result = await this.authService.handleCallback(
      provider,
      code,
      query.state as string | undefined,
      vkVerifier,
      query.device_id as string | undefined,
    );
    await this.sessionService.createSession(res, result.userId);
    if (provider === 'vk') {
      res.append('Set-Cookie', this.authService.clearVkPkceCookie());
    }

    const frontendUrl = process.env.FRONTEND_URL;
    if (frontendUrl) {
      const redirectUrl = new URL(frontendUrl);
      redirectUrl.searchParams.set('auth', 'success');
      redirectUrl.searchParams.set('provider', provider);
      redirectUrl.searchParams.set('userId', result.userId);
      return res.redirect(redirectUrl.toString());
    }

    const payload = JSON.stringify({
      ok: true,
      provider,
      userId: result.userId,
      isNewUser: result.isNewUser,
    });
    const messageTargetOrigin = frontendUrl ? new URL(frontendUrl).origin : '*';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Auth complete</title>
  </head>
  <body>
    <p>Authentication complete. You can close this window.</p>
    <script>
      try {
        window.opener && window.opener.postMessage(${payload}, ${JSON.stringify(messageTargetOrigin)});
      } catch {}
      setTimeout(() => window.close(), 300);
    </script>
  </body>
</html>`);
  }
}

@Controller('api')
export class ApiUserController {
  constructor(
    private authService: AuthService,
    private sessionService: SessionService,
  ) {}

  @Get('user')
  async getCurrentUser(@Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    const user = await this.authService.getUserById(userId);
    if (!user) throw new UnauthorizedException();
    return { user };
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res() res: Response) {
    await this.sessionService.destroySession(req, res);
    return res.json({ ok: true });
  }
}
