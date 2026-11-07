import { Injectable, BadRequestException, Logger, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import { readFileSync } from 'fs';
import { mkdir, unlink, writeFile } from 'fs/promises';
import * as https from 'https';
import { resolve } from 'path';
import { isIP } from 'net';
import * as geoip from 'geoip-lite';
import sharp = require('sharp');
import { PrismaService } from '../prisma/prisma.service';
import { OAuthProfile, ProviderName, PROVIDERS } from './auth.providers';
import { exchangeVkNativeCode, VK_IOS_CLIENT_ID, VkNativeCode } from './vk-native-auth';

type TokenResponse = {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  providerUserId?: string;
  email?: string;
  sberRqUid?: string;
};

type VkPkce = {
  verifier: string;
  challenge: string;
};

type SberResponse = {
  ok: boolean;
  status: number;
  json: any;
};

@Injectable()
export class AuthService {
  static readonly CURRENT_TERMS_VERSION = '2026-08-05';
  private readonly logger = new Logger(AuthService.name);

  constructor(private prisma: PrismaService) {}

  async getAvailableAuthProviders(clientIp: string | undefined): Promise<ProviderName[]> {
    const domesticProviders: ProviderName[] = ['yandex', 'vk'];
    const country = await this.getCountryForIp(clientIp);
    return country && country !== 'RU'
      ? ['apple', 'yandex', 'google', 'vk']
      : domesticProviders;
  }

  private async getCountryForIp(clientIp: string | undefined): Promise<string | null> {
    const forcedCountry = this.cleanString(process.env.AUTH_FORCE_COUNTRY)?.toUpperCase();
    if (forcedCountry && /^[A-Z]{2}$/.test(forcedCountry)) return forcedCountry;
    const ip = this.normalizeClientIp(clientIp);
    if (!ip) return null;
    return geoip.lookup(ip)?.country?.toUpperCase() || null;
  }

  private normalizeClientIp(value: string | undefined) {
    if (!value) return null;
    const candidate = value.split(',')[0].trim().replace(/^::ffff:/, '');
    return isIP(candidate) ? candidate : null;
  }

  async getUserById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        accounts: true,
        locationRecipients: { select: { viewerId: true } },
      },
    });
    if (!user) return null;

    const accountIdentity = this.getAccountIdentity(user.accounts);
    return {
      ...user,
      email: user.email || accountIdentity.email,
      displayName: user.displayName || accountIdentity.name,
      avatarUrl: user.avatarUrl || accountIdentity.avatarUrl,
      profileLabel: accountIdentity.label,
      locationRecipientIds: user.locationRecipients.map((recipient) => recipient.viewerId),
    };
  }

  async updateProfile(userId: string, firstNameValue: string, lastNameValue: string) {
    const firstName = this.cleanRequiredProfileName(firstNameValue, 'Имя');
    const lastName = this.cleanRequiredProfileName(lastNameValue, 'Фамилия');
    await this.prisma.user.update({
      where: { id: userId },
      data: { firstName, lastName, displayName: `${firstName} ${lastName}` },
    });
    return this.getUserById(userId);
  }

  async updateAvatar(userId: string, file?: { buffer?: Buffer; mimetype?: string; size?: number }) {
    if (!file?.buffer || !file.mimetype) throw new BadRequestException('Avatar image is missing');
    const supported = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    if (!supported) throw new BadRequestException('Unsupported avatar format');
    if (!file.size || file.size > 5 * 1024 * 1024) throw new BadRequestException('Avatar is too large');
    if (!this.matchesImageSignature(file.buffer, file.mimetype)) {
      throw new BadRequestException('Invalid avatar image');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { avatarUrl: true } });
    if (!user) throw new UnauthorizedException();

    const avatarDirectory = resolve(process.env.PUBLIC_UPLOAD_DIR || resolve(process.cwd(), '../../pub'), 'avatars');
    await mkdir(avatarDirectory, { recursive: true });
    const filename = `${userId}-${crypto.randomUUID()}.webp`;
    const normalizedAvatar = await sharp(file.buffer)
      .rotate()
      .resize(256, 256, { fit: 'cover', position: 'centre', withoutEnlargement: false })
      .webp({ quality: 84, effort: 4 })
      .toBuffer()
      .catch(() => { throw new BadRequestException('Invalid avatar image'); });
    await writeFile(resolve(avatarDirectory, filename), normalizedAvatar, { flag: 'wx' });
    const publicBase = (process.env.AUTH_CALLBACK_BASE || 'https://whoisit.site').replace(/\/$/, '');
    const avatarUrl = `${publicBase}/pub/avatars/${filename}`;

    try {
      await this.prisma.user.update({ where: { id: userId }, data: { avatarUrl } });
    } catch (error) {
      await unlink(resolve(avatarDirectory, filename)).catch(() => undefined);
      throw error;
    }
    await this.removeManagedAvatar(user.avatarUrl, avatarDirectory);
    return this.getUserById(userId);
  }

  async deleteUserAccount(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        avatarUrl: true,
        accounts: { where: { provider: 'apple' }, select: { refreshTokenEncrypted: true } },
      },
    });
    if (!user) return;

    for (const account of user.accounts) {
      if (!account.refreshTokenEncrypted) continue;
      try {
        await this.revokeAppleToken(this.decryptProviderToken(account.refreshTokenEncrypted));
      } catch (error) {
        this.logger.error(`Apple token revocation failed for user ${userId}: ${String(error)}`);
        throw new BadRequestException('Apple account authorization could not be revoked. Try again.');
      }
    }

    await this.prisma.$transaction([
      this.prisma.iosPushToken.deleteMany({ where: { userId } }),
      this.prisma.iosVoipPushToken.deleteMany({ where: { userId } }),
      this.prisma.androidPushToken.deleteMany({ where: { userId } }),
      this.prisma.oAuthAccount.deleteMany({ where: { userId } }),
      this.prisma.phoneVerification.deleteMany({ where: { userId } }),
      this.prisma.friendRequest.deleteMany({
        where: {
          OR: [{ senderId: userId }, { receiverId: userId }],
        },
      }),
      this.prisma.friendship.deleteMany({
        where: {
          OR: [{ userId }, { friendId: userId }],
        },
      }),
      this.prisma.callLog.deleteMany({
        where: {
          OR: [{ userId }, { peerId: userId }],
        },
      }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);

    const avatarDirectory = resolve(process.env.PUBLIC_UPLOAD_DIR || resolve(process.cwd(), '../../pub'), 'avatars');
    await this.removeManagedAvatar(user.avatarUrl, avatarDirectory);
  }

  async acceptTerms(userId: string, version: string) {
    if (version !== AuthService.CURRENT_TERMS_VERSION) {
      throw new BadRequestException('Unsupported terms version');
    }
    return this.prisma.user.update({
      where: { id: userId },
      data: { termsAcceptedAt: new Date(), termsVersion: version },
      select: { termsAcceptedAt: true, termsVersion: true },
    });
  }

  async acceptRegistrationConsent(userId: string, body: any) {
    if (body?.version !== '2026-11-06' || body?.personalData !== true ||
        body?.adult !== true || typeof body?.marketing !== 'boolean') {
      throw new BadRequestException('Explicit personal data consent and adult confirmation are required');
    }
    const now = new Date();
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        termsAcceptedAt: now, termsVersion: AuthService.CURRENT_TERMS_VERSION,
        personalDataConsentAt: now, adultConfirmedAt: now,
        marketingConsent: body.marketing, marketingConsentUpdatedAt: now,
        registrationConsentVersion: body.version,
      },
      select: { registrationConsentVersion: true, marketingConsent: true },
    });
  }

  async reviewLogin(login: string, password: string) {
    const credentials = [
      {
        slot: 'apple-a',
        login: process.env.REVIEW_APPLE_A_LOGIN || process.env.REVIEW_ACCOUNT_A_LOGIN || '',
        password: process.env.REVIEW_APPLE_A_PASSWORD || process.env.REVIEW_ACCOUNT_A_PASSWORD || '',
        name: 'Кто Там · Apple A',
      },
      {
        slot: 'apple-b',
        login: process.env.REVIEW_APPLE_B_LOGIN || process.env.REVIEW_ACCOUNT_B_LOGIN || '',
        password: process.env.REVIEW_APPLE_B_PASSWORD || process.env.REVIEW_ACCOUNT_B_PASSWORD || '',
        name: 'Кто Там · Apple B',
      },
      {
        slot: 'android-a',
        login: process.env.REVIEW_ANDROID_A_LOGIN || '',
        password: process.env.REVIEW_ANDROID_A_PASSWORD || '',
        name: 'Кто Там · Android A',
      },
      {
        slot: 'android-b',
        login: process.env.REVIEW_ANDROID_B_LOGIN || '',
        password: process.env.REVIEW_ANDROID_B_PASSWORD || '',
        name: 'Кто Там · Android B',
      },
    ].filter((item) => item.login && item.password);
    if (credentials.length < 2) throw new UnauthorizedException();
    const selected = credentials.find((item) => this.secureEqual(login, item.login) && this.secureEqual(password, item.password));
    if (!selected) throw new UnauthorizedException();

    const users = await this.prisma.$transaction(async (tx) => {
      const provisioned: Record<string, string> = {};
      for (const item of credentials) {
        const account = await tx.oAuthAccount.findUnique({
          where: { provider_providerUserId: { provider: 'review', providerUserId: item.login } },
          select: { userId: true },
        });
        if (account) {
          provisioned[item.slot] = account.userId;
          await tx.user.update({
            where: { id: account.userId },
            data: { displayName: item.name, termsAcceptedAt: new Date(), termsVersion: AuthService.CURRENT_TERMS_VERSION },
          });
          continue;
        }
        const user = await tx.user.create({
          data: {
            displayName: item.name,
            termsAcceptedAt: new Date(),
            termsVersion: AuthService.CURRENT_TERMS_VERSION,
            accounts: { create: { provider: 'review', providerUserId: item.login, name: item.name } },
          },
          select: { id: true },
        });
        provisioned[item.slot] = user.id;
      }
      for (const pair of [['apple-a', 'apple-b'], ['android-a', 'android-b']] as const) {
        const a = provisioned[pair[0]];
        const b = provisioned[pair[1]];
        if (!a || !b) continue;
        await tx.friendship.upsert({ where: { userId_friendId: { userId: a, friendId: b } }, create: { userId: a, friendId: b }, update: {} });
        await tx.friendship.upsert({ where: { userId_friendId: { userId: b, friendId: a } }, create: { userId: b, friendId: a }, update: {} });
      }
      return provisioned;
    });
    return users[selected.slot];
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
    if (provider === 'apple') {
      params.set('response_mode', 'form_post');
    }
    if (provider === 'vk') {
      if (!vkChallenge) {
        throw new BadRequestException('VK PKCE challenge is missing');
      }
      params.set('code_challenge', vkChallenge);
      params.set('code_challenge_method', 'S256');
    }
    if (provider === 'sber') {
      if (!state) params.set('state', crypto.randomUUID());
      params.set('nonce', crypto.randomUUID());
      params.set('client_type', process.env.SBER_CLIENT_TYPE || 'PRIVATE');
      params.set('app', process.env.SBER_AUTH_APP || 'false');
      if (process.env.SBER_IS_CLOUD === 'true') params.set('isCloud', 'true');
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
      'Path=/auth',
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
      'Path=/auth',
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
    providerUserPayload?: string,
    providerState?: string,
  ) {
    const linkUserId = this.parseState(state);
    // Routing/link parsing may strip an iOS prefix, but OAuth must round-trip
    // the exact state originally sent to the provider.
    const token = await this.exchangeCode(provider, code, providerState ?? state, vkVerifier, vkDeviceId);
    const profile = await this.fetchProfile(provider, token);
    if (provider === 'apple') {
      const appleName = this.getAppleName(providerUserPayload);
      if (appleName) {
        profile.firstName ||= appleName.firstName;
        profile.lastName ||= appleName.lastName;
        profile.name ||= appleName.name;
      }
    }
    return this.persistOAuthProfile(provider, profile, token, linkUserId);
  }

  async signInWithNativeVk(code: VkNativeCode, linkUserId?: string) {
    const token = await exchangeVkNativeCode(code, process.env.VK_IOS_CLIENT_SECRET);
    const profile = await this.fetchProfile('vk', token, VK_IOS_CLIENT_ID);
    if (profile.providerUserId !== token.providerUserId) {
      throw new UnauthorizedException('VK profile does not match authorization');
    }
    return this.persistOAuthProfile('vk', profile, token, linkUserId);
  }

  private async persistOAuthProfile(provider: ProviderName, profile: OAuthProfile, token: TokenResponse, linkUserId?: string) {
    const profileNames = this.getProfileNameParts(profile);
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

      const userUpdate: Record<string, unknown> = {};
      if (!existingAccount.user.email && profile.email) userUpdate.email = profile.email;
      if (!existingAccount.user.displayName && profile.name) userUpdate.displayName = profile.name;
      if (!existingAccount.user.firstName && profileNames.firstName) userUpdate.firstName = profileNames.firstName;
      if (!existingAccount.user.lastName && profileNames.lastName) userUpdate.lastName = profileNames.lastName;
      if (!existingAccount.user.avatarUrl && profile.avatarUrl) userUpdate.avatarUrl = profile.avatarUrl;
      if (verifiedPhoneHash) {
        userUpdate.phoneNumberHash = verifiedPhoneHash;
        userUpdate.phoneLast4 = verifiedPhone!.slice(-4);
        userUpdate.phoneVerifiedAt = new Date();
      }

      await this.prisma.$transaction([
        this.prisma.oAuthAccount.update({
          where: { id: existingAccount.id },
          data: {
            email: profile.email,
            name: profile.name,
            avatarUrl: profile.avatarUrl,
            refreshTokenEncrypted: provider === 'apple' && token.refreshToken
              ? this.encryptProviderToken(token.refreshToken)
              : undefined,
          },
        }),
        ...(Object.keys(userUpdate).length > 0
          ? [
              this.prisma.user.update({
                where: { id: existingAccount.userId },
                data: userUpdate,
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

    const linkedUser = linkedUserId
      ? await this.prisma.user.findUnique({ where: { id: linkedUserId } })
      : null;
    const user =
      (linkedUser &&
        (await this.prisma.user.update({
          where: { id: linkedUser.id },
          data: {
            email: linkedUser.email ? undefined : profile.email,
            displayName: linkedUser.displayName ? undefined : profile.name,
            firstName: linkedUser.firstName ? undefined : profileNames.firstName,
            lastName: linkedUser.lastName ? undefined : profileNames.lastName,
            avatarUrl: linkedUser.avatarUrl ? undefined : profile.avatarUrl,
            phoneNumberHash: verifiedPhoneHash,
            phoneLast4: verifiedPhone?.slice(-4),
            phoneVerifiedAt: verifiedPhone ? new Date() : undefined,
          },
        }))) ||
      (await this.prisma.user.create({
        data: {
          email: profile.email,
          displayName: profile.name,
          firstName: profileNames.firstName,
          lastName: profileNames.lastName,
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
        refreshTokenEncrypted: provider === 'apple' && token.refreshToken
          ? this.encryptProviderToken(token.refreshToken)
          : undefined,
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
    const envKey = this.getProviderEnvKey(provider, 'CLIENT_ID');
    const value = process.env[envKey];
    if (!value) throw new BadRequestException(`Missing ${envKey}`);
    return value;
  }

  private secureEqual(a: string, b: string) {
    const aa = Buffer.from(a);
    const bb = Buffer.from(b);
    return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
  }

  private getClientSecret(provider: ProviderName) {
    if (provider === 'apple') return this.buildAppleClientSecret();

    const envKey = this.getProviderEnvKey(provider, 'CLIENT_SECRET');
    const value = process.env[envKey];
    if (!value) throw new BadRequestException(`Missing ${envKey}`);
    return value;
  }

  private getProviderEnvKey(provider: ProviderName, suffix: 'CLIENT_ID' | 'CLIENT_SECRET') {
    switch (provider) {
      case 'google':
        return `GOOGLE_${suffix}`;
      case 'yandex':
        return `YANDEX_${suffix}`;
      case 'vk':
        return `VK_${suffix}`;
      case 'apple':
        return `APPLE_${suffix}`;
      case 'facebook':
        return `FACEBOOK_${suffix}`;
      case 'sber':
        return `SBER_${suffix}`;
    }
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
    const clientSecret = provider === 'sber' ? process.env.SBER_CLIENT_SECRET : this.getClientSecret(provider);

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      redirect_uri: callbackUrl,
    });
    if (clientSecret) body.set('client_secret', clientSecret);

    if (provider === 'google' || provider === 'yandex' || provider === 'vk' || provider === 'apple' || provider === 'sber') {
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

    if (provider === 'sber') {
      const rquid = this.createSberRqUid();
      const res = await this.requestSberJson(PROVIDERS[provider].tokenUrl, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
          rquid,
        },
        body: body.toString(),
      });
      if (!res.ok) throw new BadRequestException(res.json);
      return {
        accessToken: res.json.access_token,
        idToken: res.json.id_token,
        sberRqUid: rquid,
      };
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

    if (provider === 'apple') {
      return { accessToken: json.access_token, refreshToken: json.refresh_token, idToken: json.id_token };
    }

    return { accessToken: json.access_token, idToken: json.id_token };
  }

  private async fetchProfile(provider: ProviderName, token: TokenResponse, vkClientId?: string): Promise<OAuthProfile> {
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
        firstName: json.given_name,
        lastName: json.family_name,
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
        firstName: json.first_name,
        lastName: json.last_name,
        avatarUrl: json.default_avatar_id
          ? `https://avatars.yandex.net/get-yapic/${json.default_avatar_id}/islands-200`
          : undefined,
        phoneNumber: json.default_phone?.number || json.default_phone?.phone_number,
        phoneNumberVerified: Boolean(json.default_phone?.number || json.default_phone?.phone_number),
      };
    }

    if (provider === 'apple') {
      const payload = this.decodeJwtPayload(token.idToken);
      const providerUserId = payload?.sub;
      if (!providerUserId) throw new BadRequestException('Apple user id missing');
      return {
        providerUserId: String(providerUserId),
        email: this.cleanString(payload.email),
        name: undefined,
        avatarUrl: undefined,
      };
    }

    if (provider === 'facebook') {
      const fields = new URLSearchParams({
        fields: 'id,name,first_name,last_name,email,picture.type(large)',
        access_token: token.accessToken,
      });
      const res = await fetch(`https://graph.facebook.com/v20.0/me?${fields.toString()}`);
      const json = await res.json();
      if (!res.ok || json.error) throw new BadRequestException(json.error || json);
      if (!json.id) throw new BadRequestException('Facebook user id missing');
      return {
        providerUserId: String(json.id),
        email: this.cleanString(json.email),
        name: this.cleanString(json.name),
        firstName: this.cleanString(json.first_name),
        lastName: this.cleanString(json.last_name),
        avatarUrl: this.cleanString(json.picture?.data?.url),
      };
    }

    if (provider === 'sber') {
      const rquid = token.sberRqUid || this.createSberRqUid();
      const res = await this.requestSberJson(process.env.SBER_USERINFO_URL || 'https://oauth.sber.ru/ru/prod/sberbankid/v2.1/userinfo', {
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token.accessToken}`,
          'x-introspect-rquid': rquid,
        },
      });
      if (!res.ok) throw new BadRequestException(res.json);

      await this.completeSberAuth(token.accessToken, rquid);

      const payload = this.decodeJwtPayload(token.idToken);
      const providerUserId = res.json.sub || payload?.sub;
      if (!providerUserId) throw new BadRequestException('Sber user id missing');

      const name =
        this.compactNameParts(res.json.given_name, res.json.middle_name, res.json.family_name) ||
        this.cleanString(res.json.name);

      return {
        providerUserId: String(providerUserId),
        email: this.cleanString(res.json.email),
        name,
        firstName: this.cleanString(res.json.given_name),
        lastName: this.cleanString(res.json.family_name),
        avatarUrl: undefined,
        phoneNumber: this.cleanString(res.json.phone_number),
        phoneNumberVerified: Boolean(res.json.phone_number),
      };
    }

    const vkProfileBody = new URLSearchParams({
      access_token: token.accessToken,
      client_id: vkClientId || this.getClientId('vk'),
    });
    const res = await fetch('https://id.vk.ru/oauth2/user_info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: vkProfileBody,
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json();
    if (!res.ok || json.error) throw new BadRequestException(json.error || json);
    const vkUser = json.user || json.response?.user || json.response || json;
    const providerUserId = vkUser?.user_id || vkUser?.id || token.providerUserId;
    if (!providerUserId) throw new BadRequestException('VK user id missing');
    const name =
      this.compactName(vkUser.first_name, vkUser.last_name) ||
      this.cleanString(vkUser.name) ||
      this.cleanString(vkUser.display_name) ||
      this.cleanString(vkUser.screen_name) ||
      `VK ID ${providerUserId}`;
    return {
      providerUserId: String(providerUserId),
      email: vkUser.email || token.email,
      name,
      firstName: this.cleanString(vkUser.first_name),
      lastName: this.cleanString(vkUser.last_name),
      avatarUrl: vkUser.avatar || vkUser.photo_200 || vkUser.photo_max_orig || vkUser.picture,
      phoneNumber: vkUser.phone,
      phoneNumberVerified: Boolean(vkUser.phone),
    };
  }

  private compactName(firstName?: string, lastName?: string) {
    return this.cleanString([firstName, lastName].filter(Boolean).join(' '));
  }

  private compactNameParts(...parts: Array<string | undefined>) {
    return this.cleanString(parts.filter(Boolean).join(' '));
  }

  private cleanString(value?: string) {
    const trimmed = value?.trim();
    return trimmed || undefined;
  }

  private getAppleName(rawUser?: string) {
    if (!rawUser) return undefined;
    try {
      const parsed = JSON.parse(rawUser);
      const firstName = this.cleanString(parsed?.name?.firstName);
      const lastName = this.cleanString(parsed?.name?.lastName);
      const name = this.compactName(firstName, lastName) || firstName || lastName;
      return name ? { firstName, lastName, name } : undefined;
    } catch {
      return undefined;
    }
  }

  private getProfileNameParts(profile: OAuthProfile) {
    const firstName = this.cleanString(profile.firstName);
    const lastName = this.cleanString(profile.lastName);
    if (firstName || lastName) return { firstName, lastName };
    const parts = this.cleanString(profile.name)?.split(/\s+/) || [];
    return {
      firstName: parts.shift(),
      lastName: parts.length ? parts.join(' ') : undefined,
    };
  }

  private cleanRequiredProfileName(value: string, field: string) {
    const cleaned = this.cleanString(value)?.replace(/\s+/g, ' ');
    if (!cleaned) throw new BadRequestException(`${field} is required`);
    if (cleaned.length > 80) throw new BadRequestException(`${field} is too long`);
    return cleaned;
  }

  private matchesImageSignature(buffer: Buffer, mimeType: string) {
    if (mimeType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (mimeType === 'image/png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (mimeType === 'image/webp') return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    return false;
  }

  private async removeManagedAvatar(avatarUrl: string | null, avatarDirectory: string) {
    if (!avatarUrl) return;
    const match = avatarUrl.match(/\/pub\/avatars\/([^/?#]+)$/);
    if (!match || !/^[a-zA-Z0-9._-]+$/.test(match[1])) return;
    try {
      await unlink(resolve(avatarDirectory, match[1]));
    } catch {}
  }

  private getAccountIdentity(
    accounts: Array<{ provider: string; providerUserId: string; email: string | null; name: string | null; avatarUrl: string | null }>,
  ) {
    const namedAccount = accounts.find((account) => this.cleanString(account.name || undefined));
    const emailAccount = accounts.find((account) => this.cleanString(account.email || undefined));
    const avatarAccount = accounts.find((account) => this.cleanString(account.avatarUrl || undefined));
    const vkAccount = accounts.find((account) => account.provider === 'vk');
    const sberAccount = accounts.find((account) => account.provider === 'sber');
    const labeledAccount = accounts.find((account) => {
      if (account.provider === 'vk') return this.cleanString(account.providerUserId || undefined);
      if (account.provider === 'sber') return this.cleanString(account.providerUserId || undefined);
      return this.cleanString(account.provider || undefined);
    });

    return {
      name:
        this.cleanString(namedAccount?.name || undefined) ||
        (sberAccount ? `Sber ID ${sberAccount.providerUserId}` : undefined) ||
        (vkAccount ? `VK ID ${vkAccount.providerUserId}` : undefined),
      email: this.cleanString(emailAccount?.email || undefined),
      avatarUrl: this.cleanString(avatarAccount?.avatarUrl || undefined),
      label: this.getAccountLabel(labeledAccount),
    };
  }

  private getAccountLabel(
    account?: { provider: string; providerUserId: string; email: string | null; name: string | null; avatarUrl: string | null },
  ) {
    if (!account) return undefined;
    if (account.provider === 'vk') {
      const id = this.cleanString(account.providerUserId || undefined);
      return id ? `VK ID ${id}` : 'VK';
    }
    if (account.provider === 'sber') {
      const id = this.cleanString(account.providerUserId || undefined);
      return id ? `Sber ID ${id}` : 'Sber ID';
    }
    if (account.provider === 'google') return 'Google';
    if (account.provider === 'yandex') return 'Yandex';
    if (account.provider === 'apple') return 'Apple';
    if (account.provider === 'facebook') return 'Facebook';
    return this.cleanString(account.provider || undefined);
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

  private createSberRqUid() {
    return crypto.randomBytes(16).toString('hex');
  }

  private getSberCertificate() {
    const base64 = process.env.SBER_CERTIFICATE_P12_BASE64;
    if (base64) return Buffer.from(base64.replace(/\s/g, ''), 'base64');

    const path = process.env.SBER_CERTIFICATE_P12_PATH;
    if (path) return readFileSync(path);

    throw new BadRequestException('Missing SBER_CERTIFICATE_P12_BASE64');
  }

  private requestSberJson(
    urlString: string,
    options: {
      method: 'GET' | 'POST';
      headers: Record<string, string>;
      body?: string;
    },
  ): Promise<SberResponse> {
    const url = new URL(urlString);
    const pfx = this.getSberCertificate();
    const passphrase = process.env.SBER_CERTIFICATE_P12_PASSWORD;
    if (!passphrase) throw new BadRequestException('Missing SBER_CERTIFICATE_P12_PASSWORD');

    return new Promise((resolve, reject) => {
      const req = https.request(
        url,
        {
          method: options.method,
          headers: options.headers,
          pfx,
          passphrase,
          timeout: 15000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let json: any = {};
            if (text) {
              try {
                json = JSON.parse(text);
              } catch {
                json = { message: text };
              }
            }
            resolve({
              ok: Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 300),
              status: res.statusCode || 0,
              json,
            });
          });
        },
      );

      req.on('timeout', () => {
        req.destroy(new Error('Sber request timeout'));
      });
      req.on('error', reject);
      if (options.body) req.write(options.body);
      req.end();
    });
  }

  private async completeSberAuth(accessToken: string, rquid: string) {
    try {
      await this.requestSberJson(process.env.SBER_AUTH_COMPLETED_URL || 'https://oauth.sber.ru/api/v2/auth/completed', {
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${accessToken}`,
          rquid,
        },
      });
    } catch {
      // Completion is advisory for Sber ID analytics; login must not fail after profile fetch succeeded.
    }
  }

  private toBase64Url(value: Buffer) {
    return value
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  private buildAppleClientSecret() {
    const teamId = process.env.APPLE_TEAM_ID;
    const keyId = process.env.APPLE_KEY_ID;
    const clientId = process.env.APPLE_CLIENT_ID;
    const privateKey = this.getApplePrivateKey();
    if (!teamId) throw new BadRequestException('Missing APPLE_TEAM_ID');
    if (!keyId) throw new BadRequestException('Missing APPLE_KEY_ID');
    if (!clientId) throw new BadRequestException('Missing APPLE_CLIENT_ID');

    const now = Math.floor(Date.now() / 1000);
    const header = this.toBase64Url(Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' })));
    const payload = this.toBase64Url(
      Buffer.from(
        JSON.stringify({
          iss: teamId,
          iat: now,
          exp: now + 60 * 60 * 24 * 30,
          aud: 'https://appleid.apple.com',
          sub: clientId,
        }),
      ),
    );
    const data = `${header}.${payload}`;
    const signature = crypto.sign('sha256', Buffer.from(data), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    });
    return `${data}.${this.toBase64Url(signature)}`;
  }

  private encryptProviderToken(value: string) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.getProviderTokenEncryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
  }

  private decryptProviderToken(value: string) {
    const [ivRaw, tagRaw, encryptedRaw] = value.split('.');
    if (!ivRaw || !tagRaw || !encryptedRaw) throw new Error('Invalid encrypted provider token');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.getProviderTokenEncryptionKey(),
      Buffer.from(ivRaw, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encryptedRaw, 'base64url')), decipher.final()]).toString('utf8');
  }

  private getProviderTokenEncryptionKey() {
    const secret = process.env.OAUTH_TOKEN_ENCRYPTION_KEY;
    if (!secret || secret.length < 32) throw new Error('OAUTH_TOKEN_ENCRYPTION_KEY must be at least 32 characters');
    return crypto.createHash('sha256').update(secret).digest();
  }

  private async revokeAppleToken(token: string) {
    const body = new URLSearchParams({
      client_id: this.getClientId('apple'),
      client_secret: this.buildAppleClientSecret(),
      token,
      token_type_hint: 'refresh_token',
    });
    const response = await fetch('https://appleid.apple.com/auth/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) throw new Error(`Apple revoke status ${response.status}`);
  }

  private getApplePrivateKey() {
    const raw = process.env.APPLE_PRIVATE_KEY;
    if (!raw) throw new BadRequestException('Missing APPLE_PRIVATE_KEY');
    if (raw.includes('BEGIN PRIVATE KEY')) return raw.replace(/\\n/g, '\n');

    try {
      return Buffer.from(raw, 'base64').toString('utf8');
    } catch {
      return raw;
    }
  }

  private decodeJwtPayload(token?: string) {
    if (!token) return null;
    const [, payload] = token.split('.');
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    try {
      return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, any>;
    } catch {
      return null;
    }
  }
}
