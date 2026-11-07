import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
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
    @Query('linkCode') linkCode: string | undefined,
    @Query('bundleId') bundleId: string | undefined,
    @Res() res: Response,
  ) {
    const provider = getProviderName(providerParam);
    if (!provider) throw new BadRequestException('Unknown provider');

    const linkUserId = linkCode ? await this.sessionService.consumeMobileLinkCode(linkCode) : null;
    const originalState = linkUserId ? this.buildIosLinkState(linkUserId) : this.buildIosState();
    const modern = bundleId === 'site.whoisit.app';
    const state = modern ? `iosapp:${originalState}` : originalState;
    res.append('Set-Cookie', this.buildIosOAuthFlowCookie(modern ? `${provider}:site.whoisit.app` : provider));
    if (provider === 'vk') {
      const pkce = this.authService.createVkPkce();
      res.append('Set-Cookie', this.authService.buildVkPkceCookie(pkce.verifier));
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
    return this.handleAuthRequest(providerParam, query, req, res);
  }

  @Post(':provider')
  async authPost(
    @Param('provider') providerParam: string,
    @Body() body: any,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.handleAuthRequest(providerParam, body, req, res);
  }

  private async handleAuthRequest(providerParam: string, query: any, req: Request, res: Response) {
    const provider = getProviderName(providerParam);
    if (!provider) throw new BadRequestException('Unknown provider');

    const callbackState = typeof query.state === 'string' ? query.state : undefined;
    const webCallback = callbackState?.startsWith('web:') === true;
    if (webCallback && this.getCookie(req.headers.cookie, 'whoisit_web_oauth') !== `${provider}:${callbackState}`) {
      throw new BadRequestException('Invalid or expired web OAuth state');
    }
    const modernCallback = !webCallback && (callbackState?.startsWith('iosapp:') ||
      this.getCookie(req.headers.cookie, 'whoisit_ios_oauth') === `${provider}:site.whoisit.app`);
    const oauthState = callbackState?.startsWith('iosapp:') ? callbackState.slice(7)
      : webCallback ? callbackState!.slice(4) : callbackState;
    const callbackScheme = modernCallback ? 'site.whoisit.app' : undefined;

    if (query.error) {
      if (this.isIosCallback(req, query.state as string | undefined, provider)) {
        res.append('Set-Cookie', this.clearIosOAuthFlowCookie());
        if (provider === 'vk') {
          res.append('Set-Cookie', this.authService.clearVkPkceCookie());
        }
        return res.redirect(
          this.buildIosRedirect({
            ok: false,
            provider,
            error: query.error,
          }, callbackScheme),
        );
      }
      if (process.env.FRONTEND_URL) {
        res.append('Set-Cookie', this.buildWebOAuthFlowCookie('', 0));
        const redirectUrl = new URL('/web', process.env.FRONTEND_URL);
        redirectUrl.searchParams.set('auth', 'error');
        redirectUrl.searchParams.set('provider', provider);
        return res.redirect(redirectUrl.toString());
      }
      return res.status(400).json({ error: query.error, description: query.error_description });
    }

    const code = query.code as string | undefined;
    if (!code) {
      const currentUserId = await this.sessionService.getUserId(req);
      const state = `web:${this.authService.buildState(currentUserId || undefined) || randomUUID()}`;
      res.append('Set-Cookie', this.clearIosOAuthFlowCookie());
      res.append('Set-Cookie', this.buildWebOAuthFlowCookie(`${provider}:${state}`));
      if (provider === 'vk') {
        const pkce = this.authService.createVkPkce();
        res.append('Set-Cookie', this.authService.buildVkPkceCookie(pkce.verifier));
        const url = this.authService.getAuthUrl(provider, state, pkce.challenge);
        return res.redirect(url);
      }
      const url = this.authService.getAuthUrl(provider, state);
      return res.redirect(url);
    }

    const vkVerifier = this.authService.getVkPkceVerifier(req.headers.cookie);
    const isIosCallback = this.isIosCallback(req, query.state as string | undefined, provider);
    const result = await this.authService.handleCallback(
      provider,
      code,
      oauthState,
      vkVerifier,
      query.device_id as string | undefined,
      typeof query.user === 'string' ? query.user : undefined,
      callbackState,
    );
    const mobileCode = isIosCallback
      ? await this.sessionService.createMobileAuthCode(result.userId)
      : await this.sessionService.createSession(res, result.userId);
    if (provider === 'vk') {
      res.append('Set-Cookie', this.authService.clearVkPkceCookie());
    }
    if (isIosCallback) {
      res.append('Set-Cookie', this.clearIosOAuthFlowCookie());
    }
    if (webCallback) res.append('Set-Cookie', this.buildWebOAuthFlowCookie('', 0));

    if (isIosCallback) {
      return res.redirect(
        this.buildIosRedirect({
          ok: true,
          provider,
          userId: result.userId,
          isNewUser: result.isNewUser,
          code: mobileCode,
        }, callbackScheme),
      );
    }

    const frontendUrl = process.env.FRONTEND_URL;
    if (frontendUrl) {
      const redirectUrl = new URL(frontendUrl);
      redirectUrl.pathname = '/web';
      redirectUrl.search = '';
      redirectUrl.hash = '';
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

  private buildIosLinkState(userId: string) {
    const state = this.authService.buildState(userId);
    if (!state) throw new BadRequestException('Missing AUTH_STATE_SECRET');
    return `ioslink:${state}`;
  }

  private isIosState(state?: string) {
    return typeof state === 'string' && (state.startsWith('ios:') || state.startsWith('ioslink:') || state.startsWith('iosapp:'));
  }

  private isIosCallback(req: Request, state: string | undefined, provider: string) {
    if (state?.startsWith('web:')) return false;
    if (this.isIosState(state)) return true;
    const flow = this.getCookie(req.headers.cookie, 'whoisit_ios_oauth');
    return flow === provider || flow === `${provider}:site.whoisit.app`;
  }

  private buildWebOAuthFlowCookie(value: string, maxAge = 600) {
    return [
      `whoisit_web_oauth=${encodeURIComponent(value)}`, 'Path=/auth',
      'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`,
      ...(process.env.NODE_ENV === 'production' ? ['Secure'] : []),
    ].join('; ');
  }

  private buildIosOAuthFlowCookie(provider: string) {
    const parts = [
      `whoisit_ios_oauth=${encodeURIComponent(provider)}`,
      'Path=/auth',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=600',
    ];
    if (process.env.NODE_ENV === 'production') parts.push('Secure');
    return parts.join('; ');
  }

  private clearIosOAuthFlowCookie() {
    const parts = [
      'whoisit_ios_oauth=',
      'Path=/auth',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (process.env.NODE_ENV === 'production') parts.push('Secure');
    return parts.join('; ');
  }

  private getCookie(cookieHeader: string | undefined, name: string) {
    if (!cookieHeader) return undefined;
    for (const cookie of cookieHeader.split(';')) {
      const [cookieName, ...rest] = cookie.trim().split('=');
      if (cookieName === name) return decodeURIComponent(rest.join('='));
    }
    return undefined;
  }

  private buildIosRedirect(params: Record<string, string | boolean | undefined>, callbackScheme?: string) {
    const scheme = callbackScheme === 'site.whoisit.app' ? callbackScheme : process.env.IOS_OAUTH_REDIRECT_SCHEME || 'whoisit';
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

  @Get('auth-providers')
  async getAuthProviders(@Req() req: Request) {
    const nginxClientIp = req.headers['x-client-ip'];
    const clientIp = typeof nginxClientIp === 'string' && nginxClientIp
      ? nginxClientIp
      : req.socket.remoteAddress;
    return { providers: await this.authService.getAvailableAuthProviders(clientIp) };
  }

  @Get('user')
  async getCurrentUser(@Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    const user = await this.authService.getUserById(userId);
    if (!user) throw new UnauthorizedException();
    return { user };
  }

  @Patch('user/profile')
  async updateProfile(
    @Body('firstName') firstName: string,
    @Body('lastName') lastName: string,
    @Req() req: Request,
  ) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    const user = await this.authService.updateProfile(userId, firstName || '', lastName || '');
    return { user };
  }

  @Post('user/avatar')
  @UseInterceptors(FileInterceptor('avatar', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async updateAvatar(@UploadedFile() file: any, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    const user = await this.authService.updateAvatar(userId, file);
    return { user };
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res() res: Response) {
    await this.sessionService.destroySession(req, res);
    return res.json({ ok: true });
  }

  @Delete('user')
  async deleteCurrentUser(@Req() req: Request, @Res() res: Response) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();

    await this.authService.deleteUserAccount(userId);
    await this.sessionService.destroySession(req, res);
    return res.json({ ok: true });
  }

  @Post('user/accept-terms')
  async acceptTerms(@Body('version') version: string, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.authService.acceptTerms(userId, version || '');
  }

  @Post('user/registration-consent')
  async acceptRegistrationConsent(@Body() body: unknown, @Req() req: Request) {
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();
    return this.authService.acceptRegistrationConsent(userId, body);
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

  @Post('vk/ios-session')
  async createNativeVkSession(@Body() body: any) {
    if (body?.linkCode !== undefined && (typeof body.linkCode !== 'string' || !body.linkCode || body.linkCode.length > 512)) {
      throw new BadRequestException('Invalid link code');
    }
    const linkUserId = body?.linkCode
      ? await this.sessionService.consumeMobileLinkCode(body.linkCode)
      : undefined;
    if (body?.linkCode && !linkUserId) throw new UnauthorizedException('Link request expired');
    const result = await this.authService.signInWithNativeVk(body, linkUserId || undefined);
    const sid = await this.sessionService.createSessionId(result.userId);
    return { sid, cookieName: this.sessionService.getCookieName() };
  }

  @Post('review-session')
  async createReviewSession(@Body('login') login: string, @Body('password') password: string) {
    const userId = await this.authService.reviewLogin(login || '', password || '');
    const sid = await this.sessionService.createSessionId(userId);
    return { sid, cookieName: this.sessionService.getCookieName() };
  }

  @Post('oauth-link/:provider')
  async createOAuthLink(
    @Param('provider') providerParam: string,
    @Req() req: Request,
  ) {
    const provider = getProviderName(providerParam);
    if (!provider) throw new BadRequestException('Unknown provider');
    const userId = await this.sessionService.getUserId(req);
    if (!userId) throw new UnauthorizedException();

    const linkCode = await this.sessionService.createMobileLinkCode(userId);
    const base = process.env.AUTH_CALLBACK_BASE || 'https://whoisit.site';
    const url = new URL(`${base.replace(/\/$/, '')}/auth/ios/${provider}`);
    url.searchParams.set('linkCode', linkCode);
    return { url: url.toString() };
  }
}
