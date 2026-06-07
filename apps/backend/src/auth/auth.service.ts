import { Injectable, BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { OAuthProfile, ProviderName, PROVIDERS } from './auth.providers';

type TokenResponse = {
  accessToken: string;
  idToken?: string;
  providerUserId?: string;
  email?: string;
};

type VkPkce = {
  verifier: string;
  challenge: string;
};

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService) {}

  async getUserById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        accounts: true,
      },
    });
  }

  getAuthUrl(provider: ProviderName, state?: string, vkChallenge?: string) {
    const config = PROVIDERS[provider];
    const callbackUrl = this.getCallbackUrl(provider);
    const clientId = this.getClientId(provider);

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: callbackUrl,
      scope: config.scope.join(' '),
    });

    if (state) params.set('state', state);
    if (provider === 'vk') {
      if (!vkChallenge) {
        throw new BadRequestException('VK PKCE challenge is missing');
      }
      params.set('code_challenge', vkChallenge);
      params.set('code_challenge_method', 'S256');
    }

    return `${config.authorizeUrl}?${params.toString()}`;
  }

  createVkPkce(): VkPkce {
    const verifier = this.toBase64Url(crypto.randomBytes(32));
    const challenge = this.toBase64Url(crypto.createHash('sha256').update(verifier).digest());
    return { verifier, challenge };
  }

  buildVkPkceCookie(verifier: string) {
    const parts = [
      `vk_pkce_verifier=${encodeURIComponent(verifier)}`,
      'Path=/auth/vk',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=600',
    ];
    if (process.env.NODE_ENV === 'production') parts.push('Secure');
    return parts.join('; ');
  }

  clearVkPkceCookie() {
    const parts = [
      'vk_pkce_verifier=',
      'Path=/auth/vk',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (process.env.NODE_ENV === 'production') parts.push('Secure');
    return parts.join('; ');
  }

  getVkPkceVerifier(cookieHeader?: string) {
    if (!cookieHeader) return undefined;
    const cookies = cookieHeader.split(';');
    for (const cookie of cookies) {
      const [name, ...rest] = cookie.trim().split('=');
      if (name === 'vk_pkce_verifier') return decodeURIComponent(rest.join('='));
    }
    return undefined;
  }

  async handleCallback(
    provider: ProviderName,
    code: string,
    state?: string,
    vkVerifier?: string,
    vkDeviceId?: string,
  ) {
    const linkUserId = this.parseState(state);
    const token = await this.exchangeCode(provider, code, state, vkVerifier, vkDeviceId);
    const profile = await this.fetchProfile(provider, token);
    const verifiedPhone = this.getVerifiedPhone(profile);
    const verifiedPhoneHash = verifiedPhone ? this.hashPhoneNumber(verifiedPhone) : undefined;
    const phoneUser = verifiedPhoneHash
      ? await this.prisma.user.findUnique({
          where: { phoneNumberHash: verifiedPhoneHash },
          select: { id: true },
        })
      : null;

    const existingAccount = await this.prisma.oAuthAccount.findUnique({
      where: {
        provider_providerUserId: {
          provider,
          providerUserId: profile.providerUserId,
        },
      },
      include: { user: true },
    });

    if (existingAccount) {
      if (linkUserId && existingAccount.userId !== linkUserId) {
        throw new BadRequestException('OAuth account is already linked to another user');
      }
      if (phoneUser && phoneUser.id !== existingAccount.userId) {
        throw new BadRequestException('Phone number is already linked to another user');
      }

      await this.prisma.$transaction([
        this.prisma.oAuthAccount.update({
          where: { id: existingAccount.id },
          data: {
            email: profile.email,
            name: profile.name,
            avatarUrl: profile.avatarUrl,
          },
        }),
        ...(verifiedPhoneHash
          ? [
              this.prisma.user.update({
                where: { id: existingAccount.userId },
                data: {
                  phoneNumberHash: verifiedPhoneHash,
                  phoneLast4: verifiedPhone!.slice(-4),
                  phoneVerifiedAt: new Date(),
                },
              }),
            ]
          : []),
      ]);

      return { userId: existingAccount.userId, accountId: existingAccount.id, isNewUser: false };
    }

    const linkedUserId =
      (linkUserId &&
        (await this.prisma.user.findUnique({ where: { id: linkUserId } }))?.id) ||
      phoneUser?.id ||
      null;

    if (linkUserId && phoneUser && phoneUser.id !== linkUserId) {
      throw new BadRequestException('Phone number is already linked to another user');
    }

    const user =
      (linkedUserId &&
        (await this.prisma.user.update({
          where: { id: linkedUserId },
          data: {
            email: profile.email || undefined,
            displayName: profile.name || undefined,
            avatarUrl: profile.avatarUrl || undefined,
            phoneNumberHash: verifiedPhoneHash,
            phoneLast4: verifiedPhone?.slice(-4),
            phoneVerifiedAt: verifiedPhone ? new Date() : undefined,
          },
        }))) ||
      (await this.prisma.user.create({
        data: {
          email: profile.email,
          displayName: profile.name,
          avatarUrl: profile.avatarUrl,
          phoneNumberHash: verifiedPhoneHash,
          phoneLast4: verifiedPhone?.slice(-4),
          phoneVerifiedAt: verifiedPhone ? new Date() : undefined,
        },
      }));

    const account = await this.prisma.oAuthAccount.create({
      data: {
        provider,
        providerUserId: profile.providerUserId,
        email: profile.email,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        userId: user.id,
      },
    });

    return { userId: user.id, accountId: account.id, isNewUser: !linkedUserId };
  }

  buildState(linkUserId?: string) {
    if (!linkUserId) return undefined;
    const secret = process.env.AUTH_STATE_SECRET;
    if (!secret) return undefined;
    const ts = Date.now().toString();
    const data = `${linkUserId}:${ts}`;
    const sig = crypto.createHmac('sha256', secret).update(data).digest('hex');
    return `${data}:${sig}`;
  }

  private parseState(state?: string) {
    if (!state) return undefined;
    const secret = process.env.AUTH_STATE_SECRET;
    if (!secret) return undefined;
    if (state.startsWith('ioslink:')) state = state.slice('ioslink:'.length);
    const parts = state.split(':');
    if (parts.length !== 3) return undefined;
    const [userId, ts, sig] = parts;
    const data = `${userId}:${ts}`;
    const expected = crypto.createHmac('sha256', secret).update(data).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return undefined;
    const ageMs = Date.now() - Number(ts);
    if (!Number.isFinite(ageMs) || ageMs > 10 * 60 * 1000) return undefined;
    return userId;
  }

  private getClientId(provider: ProviderName) {
    const envKey =
      provider === 'google'
        ? 'GOOGLE_CLIENT_ID'
        : provider === 'yandex'
          ? 'YANDEX_CLIENT_ID'
          : 'VK_CLIENT_ID';
    const value = process.env[envKey];
    if (!value) throw new BadRequestException(`Missing ${envKey}`);
    return value;
  }

  private getClientSecret(provider: ProviderName) {
    const envKey =
      provider === 'google'
        ? 'GOOGLE_CLIENT_SECRET'
        : provider === 'yandex'
          ? 'YANDEX_CLIENT_SECRET'
          : 'VK_CLIENT_SECRET';
    const value = process.env[envKey];
    if (!value) throw new BadRequestException(`Missing ${envKey}`);
    return value;
  }

  private getCallbackUrl(provider: ProviderName) {
    const base = process.env.AUTH_CALLBACK_BASE || 'https://whoisit.site';
    return `${base.replace(/\/$/, '')}/auth/${provider}`;
  }

  private async exchangeCode(
    provider: ProviderName,
    code: string,
    state?: string,
    vkVerifier?: string,
    vkDeviceId?: string,
  ): Promise<TokenResponse> {
    const callbackUrl = this.getCallbackUrl(provider);
    const clientId = this.getClientId(provider);
    const clientSecret = this.getClientSecret(provider);

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: callbackUrl,
    });

    if (provider === 'google' || provider === 'yandex' || provider === 'vk') {
      body.set('grant_type', 'authorization_code');
    }
    if (provider === 'vk' && vkVerifier) {
      body.set('code_verifier', vkVerifier);
    }
    if (provider === 'vk' && vkDeviceId) {
      body.set('device_id', vkDeviceId);
    }
    if (provider === 'vk' && state) {
      body.set('state', state);
    }

    const res = await fetch(PROVIDERS[provider].tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    const json = await res.json();
    if (!res.ok) {
      throw new BadRequestException(json);
    }

    if (provider === 'vk') {
      return {
        accessToken: json.access_token,
        providerUserId: String(json.user_id),
        email: json.email,
      };
    }

    return { accessToken: json.access_token, idToken: json.id_token };
  }

  private async fetchProfile(provider: ProviderName, token: TokenResponse): Promise<OAuthProfile> {
    if (provider === 'google') {
      const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${token.accessToken}` },
      });
      const json = await res.json();
      if (!res.ok) throw new BadRequestException(json);
      return {
        providerUserId: String(json.sub),
        email: json.email,
        name: json.name,
        avatarUrl: json.picture,
        phoneNumber: json.phone_number,
        phoneNumberVerified: json.phone_number_verified === true,
      };
    }

    if (provider === 'yandex') {
      const res = await fetch('https://login.yandex.ru/info?format=json', {
        headers: { Authorization: `OAuth ${token.accessToken}` },
      });
      const json = await res.json();
      if (!res.ok) throw new BadRequestException(json);
      return {
        providerUserId: String(json.id),
        email: json.default_email,
        name: json.real_name || json.display_name,
        avatarUrl: json.default_avatar_id
          ? `https://avatars.yandex.net/get-yapic/${json.default_avatar_id}/islands-200`
          : undefined,
        phoneNumber: json.default_phone?.number || json.default_phone?.phone_number,
        phoneNumberVerified: Boolean(json.default_phone?.number || json.default_phone?.phone_number),
      };
    }

    const vkProfileBody = new URLSearchParams({
      access_token: token.accessToken,
      client_id: this.getClientId('vk'),
    });
    const res = await fetch('https://id.vk.ru/oauth2/user_info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: vkProfileBody,
    });
    const json = await res.json();
    if (!res.ok || json.error) throw new BadRequestException(json.error || json);
    const vkUser = json.user;
    if (!vkUser?.user_id) throw new BadRequestException('VK user id missing');
    return {
      providerUserId: String(vkUser.user_id),
      email: vkUser.email || token.email,
      name: `${vkUser.first_name || ''} ${vkUser.last_name || ''}`.trim() || undefined,
      avatarUrl: vkUser.avatar,
      phoneNumber: vkUser.phone,
      phoneNumberVerified: Boolean(vkUser.phone),
    };
  }

  private getVerifiedPhone(profile: OAuthProfile) {
    if (!profile.phoneNumber || !profile.phoneNumberVerified) return undefined;
    return this.normalizePhoneNumber(profile.phoneNumber);
  }

  private normalizePhoneNumber(value: string) {
    const trimmed = value.trim();
    const digits = trimmed.replace(/\D/g, '');

    if (digits.length === 11 && digits.startsWith('8')) return `+7${digits.slice(1)}`;
    if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;

    return undefined;
  }

  private hashPhoneNumber(phoneNumber: string) {
    const secret = process.env.PHONE_HASH_SECRET;
    if (!secret) throw new BadRequestException('Missing PHONE_HASH_SECRET');
    return crypto.createHash('sha256').update(`${secret}:${phoneNumber}`).digest('hex');
  }

  private toBase64Url(value: Buffer) {
    return value
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
}
