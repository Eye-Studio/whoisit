import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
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

  @Get('ios/:provider')
  async iosAuth(
    @Param('provider') providerParam: string,
    @Res() res: Response,
  ) {
    const provider = getProviderName(providerParam);
    if (!provider) throw new BadRequestException('Unknown provider');

    const state = this.buildIosState();
    if (provider === 'vk') {
      const pkce = this.authService.createVkPkce();
      res.setHeader('Set-Cookie', this.authService.buildVkPkceCookie(pkce.verifier));
      return res.redirect(this.authService.getAuthUrl(provider, state, pkce.challenge));
    }

    return res.redirect(this.authService.getAuthUrl(provider, state));
  }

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
      if (this.isIosState(query.state as string | undefined)) {
        return res.redirect(
          this.buildIosRedirect({
            ok: false,
            provider,
            error: query.error,
          }),
        );
      }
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
    const mobileCode = this.isIosState(query.state as string | undefined)
      ? await this.sessionService.createMobileAuthCode(result.userId)
      : await this.sessionService.createSession(res, result.userId);
    if (provider === 'vk') {
      res.append('Set-Cookie', this.authService.clearVkPkceCookie());
    }

    if (this.isIosState(query.state as string | undefined)) {
      return res.redirect(
        this.buildIosRedirect({
          ok: true,
          provider,
          userId: result.userId,
          isNewUser: result.isNewUser,
          code: mobileCode,
        }),
      );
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

  private buildIosState() {
    return `ios:${randomUUID()}`;
  }

  private isIosState(state?: string) {
    return typeof state === 'string' && state.startsWith('ios:');
  }

  private buildIosRedirect(params: Record<string, string | boolean | undefined>) {
    const scheme = process.env.IOS_OAUTH_REDIRECT_SCHEME || 'whoisit';
    const url = new URL(`${scheme}://oauth`);
    url.searchParams.set('cookieName', this.sessionService.getCookieName());

    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      url.searchParams.set(key, String(value));
    }

    return url.toString();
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

  @Post('mobile-session')
  async createMobileSession(@Body('code') code: string) {
    if (!code) throw new BadRequestException('Missing code');
    const sid = await this.sessionService.consumeMobileAuthCode(code);
    if (!sid) throw new UnauthorizedException();
    return {
      sid,
      cookieName: this.sessionService.getCookieName(),
    };
  }
}
