export type ProviderName = 'google' | 'yandex' | 'vk' | 'apple' | 'facebook';

export type OAuthProfile = {
  providerUserId: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  phoneNumber?: string;
  phoneNumberVerified?: boolean;
};

export type ProviderConfig = {
  name: ProviderName;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string[];
};

export const PROVIDERS: Record<ProviderName, ProviderConfig> = {
  google: {
    name: 'google',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: ['openid', 'email', 'profile'],
  },
  yandex: {
    name: 'yandex',
    authorizeUrl: 'https://oauth.yandex.com/authorize',
    tokenUrl: 'https://oauth.yandex.com/token',
    scope: ['login:email', 'login:info', 'login:avatar'],
  },
  vk: {
    name: 'vk',
    authorizeUrl: 'https://id.vk.ru/authorize',
    tokenUrl: 'https://id.vk.ru/oauth2/auth',
    scope: ['email', 'phone', 'photos'],
  },
  apple: {
    name: 'apple',
    authorizeUrl: 'https://appleid.apple.com/auth/authorize',
    tokenUrl: 'https://appleid.apple.com/auth/token',
    scope: ['name', 'email'],
  },
  facebook: {
    name: 'facebook',
    authorizeUrl: 'https://www.facebook.com/v20.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v20.0/oauth/access_token',
    scope: ['public_profile', 'email'],
  },
};

export function getProviderName(value: string): ProviderName | null {
  if (value === 'google' || value === 'yandex' || value === 'vk' || value === 'apple' || value === 'facebook') return value;
  return null;
}
