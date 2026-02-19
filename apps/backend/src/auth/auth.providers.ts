export type ProviderName = 'google' | 'yandex' | 'vk';

export type OAuthProfile = {
  providerUserId: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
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
    scope: ['login:email', 'login:info'],
  },
  vk: {
    name: 'vk',
    authorizeUrl: 'https://oauth.vk.com/authorize',
    tokenUrl: 'https://oauth.vk.com/access_token',
    scope: ['email'],
  },
};

export function getProviderName(value: string): ProviderName | null {
  if (value === 'google' || value === 'yandex' || value === 'vk') return value;
  return null;
}
