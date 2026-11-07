import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

export const VK_IOS_CLIENT_ID = '54626428';

export type VkNativeCode = {
  code: string;
  state: string;
  codeVerifier: string;
  deviceId: string;
  redirectUri: string;
};

export function validateVkNativeCode(value: any): VkNativeCode {
  if (!value || ['code', 'state', 'codeVerifier', 'deviceId', 'redirectUri'].some(key =>
    typeof value[key] !== 'string' || !value[key] || value[key].length > 4096)) {
    throw new BadRequestException('Invalid VK authorization response');
  }
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(value.codeVerifier)) {
    throw new BadRequestException('Invalid VK PKCE verifier');
  }
  let redirect: URL;
  try { redirect = new URL(value.redirectUri); } catch {
    throw new BadRequestException('Invalid VK redirect');
  }
  // SDK may append oauth2_params/v; preserve those bytes for the exchange,
  // while preventing arbitrary web redirects or another application's scheme.
  if (redirect.protocol !== `vk${VK_IOS_CLIENT_ID}:` || redirect.hostname !== 'vk.ru' ||
      redirect.pathname !== '/blank.html' || redirect.username || redirect.password || redirect.port || redirect.hash) {
    throw new BadRequestException('Invalid VK redirect');
  }
  return value;
}

export async function exchangeVkNativeCode(value: any, secret: string | undefined, request = fetch) {
  const input = validateVkNativeCode(value);
  if (!secret) throw new ServiceUnavailableException('Native VK login is not configured');
  const body = new URLSearchParams({
    grant_type: 'authorization_code', client_id: VK_IOS_CLIENT_ID, client_secret: secret,
    code: input.code, code_verifier: input.codeVerifier, device_id: input.deviceId,
    redirect_uri: input.redirectUri, state: input.state,
  });
  let response: Response;
  let token: any;
  try {
    response = await request('https://id.vk.ru/oauth2/auth', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body, signal: AbortSignal.timeout(15000),
    });
    token = await response.json();
  } catch {
    throw new ServiceUnavailableException('VK is temporarily unavailable');
  }
  if (!response.ok || token.error || typeof token.access_token !== 'string' || !token.access_token ||
      !/^\d+$/.test(String(token.user_id ?? '')) || token.state !== input.state) {
    // Never return VK's raw payload: it can contain tokens and request details.
    throw new UnauthorizedException('VK authorization could not be verified');
  }
  return { accessToken: token.access_token as string, providerUserId: String(token.user_id), email: token.email };
}
