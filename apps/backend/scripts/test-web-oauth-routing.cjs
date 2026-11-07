const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthController } = require('../dist/auth/auth.controller');

for (const provider of ['vk', 'yandex', 'google']) {
  test(`${provider}: web callback goes to /web despite stale iOS cookie`, async () => {
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://whoisit.site/';
    try {
      const state = 'web:nonce';
      let received;
      let sessionCreated = false;
      const controller = new AuthController({
        getVkPkceVerifier: () => 'verifier', clearVkPkceCookie: () => 'clear',
        handleCallback: async (...args) => { received = args; return { userId: 'qa-user', isNewUser: false }; },
      }, {
        createSession: async () => { sessionCreated = true; return 'sid'; },
        createMobileAuthCode: () => { throw new Error('Web must not create a mobile code'); },
      });
      let redirect;
      const cookie = `whoisit_ios_oauth=${encodeURIComponent(provider + ':site.whoisit.app')}; whoisit_web_oauth=${encodeURIComponent(provider + ':' + state)}`;
      await controller.handleAuthRequest(provider, { code: 'code', state }, { headers: { cookie } }, {
        append: () => {}, redirect: url => { redirect = url; },
      });
      assert.equal(sessionCreated, true);
      assert.equal(new URL(redirect).pathname, '/web');
      assert.equal(new URL(redirect).searchParams.get('auth'), 'success');
      assert.equal(received[2], 'nonce');
      assert.equal(received[6], state, 'VK must exchange the original state');
    } finally {
      if (previous === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previous;
    }
  });
  test(`${provider}: web start clears iOS routing and binds a web state cookie`, async () => {
    const cookies = [];
    let outgoingState;
    const controller = new AuthController({
      buildState: () => undefined, createVkPkce: () => ({ verifier: 'v', challenge: 'c' }),
      buildVkPkceCookie: () => 'vk_pkce_verifier=v',
      getAuthUrl: (_, state) => { outgoingState = state; return 'https://provider.example'; },
    }, { getUserId: async () => null });
    await controller.handleAuthRequest(provider, {}, { headers: {} }, {
      append: (_, value) => cookies.push(value), redirect: () => {},
    });
    assert.ok(outgoingState.startsWith('web:'));
    assert.ok(cookies.some(value => value.includes('whoisit_ios_oauth=;') && value.includes('Max-Age=0')));
    assert.ok(cookies.some(value => value.startsWith('whoisit_web_oauth=')));
    if (provider === 'vk') assert.ok(cookies.some(value => value.startsWith('vk_pkce_verifier=')));
  });
}

test('web callback with missing or mismatched state cookie is rejected before token exchange', async () => {
  const controller = new AuthController({}, {});
  await assert.rejects(controller.handleAuthRequest('yandex', { code: 'code', state: 'web:nonce' }, { headers: {} }, {}), /Invalid or expired/);
});

test('cancelled web authorization returns to the app, never to an iOS scheme', async () => {
  const previous = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = 'https://whoisit.site';
  try {
    const controller = new AuthController({}, {});
    let redirect;
    const state = 'web:nonce';
    await controller.handleAuthRequest('yandex', { error: 'access_denied', state }, {
      headers: { cookie: `whoisit_web_oauth=${encodeURIComponent('yandex:' + state)}; whoisit_ios_oauth=yandex` },
    }, { append: () => {}, redirect: url => { redirect = url; } });
    assert.equal(new URL(redirect).pathname, '/web');
    assert.equal(new URL(redirect).searchParams.get('auth'), 'error');
  } finally {
    if (previous === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previous;
  }
});
