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
    scope: ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/user.phonenumbers.read'],
  },
  yandex: {
    name: 'yandex',
    authorizeUrl: 'https://oauth.yandex.com/authorize',
    tokenUrl: 'https://oauth.yandex.com/token',
    scope: ['login:email', 'login:info', 'login:avatar', 'login:phone'],
  },
  vk: {
    name: 'vk',
    authorizeUrl: 'https://id.vk.com/authorize',
    tokenUrl: 'https://oauth.vk.com/access_token',
    scope: ['email', 'phone', 'photos'],
  },
};

export function getProviderName(value: string): ProviderName | null {
  if (value === 'google' || value === 'yandex' || value === 'vk') return value;
  return null;
}
