const { test } = require('node:test');
const assert = require('node:assert/strict');
const { exchangeVkNativeCode, validateVkNativeCode } = require('../dist/auth/vk-native-auth');
const { AuthService } = require('../dist/auth/auth.service');
const { ApiUserController } = require('../dist/auth/auth.controller');

const valid = () => ({ code: 'authorization-code', state: 'native-random-state', codeVerifier: 'a'.repeat(43),
  deviceId: 'device-session', redirectUri: 'vk54626428://vk.ru/blank.html?oauth2_params=test&v=2.9.5' });

test('native exchange is bound to iOS client, redirect, verifier and state', async () => {
  let request;
  const token = await exchangeVkNativeCode(valid(), 'test-secret', async (url, options) => {
    request = { url, ...options };
    return Response.json({ access_token: 'verified-token', user_id: 123, state: valid().state });
  });
  assert.equal(request.url, 'https://id.vk.ru/oauth2/auth');
  assert.equal(request.body.get('client_id'), '54626428');
  assert.equal(request.body.get('client_secret'), 'test-secret');
  assert.equal(request.body.get('redirect_uri'), valid().redirectUri);
  assert.equal(request.body.get('state'), valid().state);
  assert.equal(request.body.get('code_verifier'), valid().codeVerifier);
  assert.equal(token.providerUserId, '123');
});

test('invalid payloads and another client callback never reach VK', async () => {
  for (const value of [null, {}, { ...valid(), code: [] }, { ...valid(), codeVerifier: 'short' },
    ...['https://whoisit.site/auth/vk', 'vk54626426://vk.ru/blank.html', 'vk54626428://evil.test/blank.html',
      'vk54626428://user@vk.ru/blank.html', 'vk54626428://vk.ru/blank.html#token']
      .map(redirectUri => ({ ...valid(), redirectUri }))]) {
    assert.throws(() => validateVkNativeCode(value));
  }
  await assert.rejects(exchangeVkNativeCode(valid(), undefined, () => assert.fail('must not fetch')));
});

test('VK errors including HTTP 200 errors, missing identity and state mismatch fail closed', async () => {
  for (const token of [{ error: 'invalid_grant', access_token: 'DO_NOT_LEAK' },
    { access_token: 'DO_NOT_LEAK', user_id: 123, state: 'wrong' },
    { access_token: 'DO_NOT_LEAK', state: valid().state },
    { user_id: 123, state: valid().state }]) {
    await assert.rejects(exchangeVkNativeCode(valid(), 'test-secret', async () => Response.json(token)), error => {
      assert.equal(error.getStatus(), 401);
      assert.ok(!error.message.includes('DO_NOT_LEAK'));
      return true;
    });
  }
});

test('network errors are sanitized', async () => {
  await assert.rejects(exchangeVkNativeCode(valid(), 'test-secret', async () => { throw Error('token=DO_NOT_LEAK'); }), error => {
    assert.equal(error.getStatus(), 503);
    assert.ok(!error.message.includes('DO_NOT_LEAK'));
    return true;
  });
});

test('native account linking requires a valid one-use server link code', async () => {
  let linkedUser;
  const controller = new ApiUserController({ signInWithNativeVk: async (body, user) => {
    linkedUser = user; return { userId: user || 'existing-vk-user' };
  } }, {
    consumeMobileLinkCode: async code => code === 'valid-link' ? 'current-user' : null,
    createSessionId: async user => `sid-for-${user}`, getCookieName: () => 'whoisit_sid',
  });
  assert.equal((await controller.createNativeVkSession(valid())).sid, 'sid-for-existing-vk-user');
  assert.equal(linkedUser, undefined);
  assert.equal((await controller.createNativeVkSession({ ...valid(), linkCode: 'valid-link' })).sid, 'sid-for-current-user');
  await assert.rejects(controller.createNativeVkSession({ ...valid(), linkCode: 'expired-link' }));
  await assert.rejects(controller.createNativeVkSession({ ...valid(), linkCode: {} }));
});

test('verified native identity uses the same vk account namespace, never a client userId', async () => {
  const previousFetch = global.fetch;
  const previousSecret = process.env.VK_IOS_CLIENT_SECRET;
  process.env.VK_IOS_CLIENT_SECRET = 'test-secret';
  const service = new AuthService({});
  let persisted;
  global.fetch = async (url, options) => {
    if (url.endsWith('/auth')) return Response.json({ access_token: 'token', user_id: 123, state: valid().state });
    assert.equal(options.body.get('client_id'), '54626428');
    return Response.json({ user: { user_id: 123, first_name: 'Test' } });
  };
  service.persistOAuthProfile = async (provider, profile, token, linked) => { persisted = { provider, profile, linked }; return { userId: 'same-existing-user' }; };
  try {
    assert.equal((await service.signInWithNativeVk({ ...valid(), userId: 'attacker' })).userId, 'same-existing-user');
    assert.equal(persisted.provider, 'vk');
    assert.equal(persisted.profile.providerUserId, '123');
    service.fetchProfile = async () => ({ providerUserId: 'different-user' });
    await assert.rejects(service.signInWithNativeVk(valid()));
  } finally {
    global.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.VK_IOS_CLIENT_SECRET;
    else process.env.VK_IOS_CLIENT_SECRET = previousSecret;
  }
});
