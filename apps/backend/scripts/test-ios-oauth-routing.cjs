const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthController } = require('../dist/auth/auth.controller');

test('OAuth returns to the requesting app; signed linking state survives routing', async () => {
  for (const [state, expectedState, scheme] of [
    ['ios:nonce', 'ios:nonce', 'whoisit'],
    ['iosapp:ios:nonce', 'ios:nonce', 'site.whoisit.app'],
    ['iosapp:ioslink:signed-value', 'ioslink:signed-value', 'site.whoisit.app'],
  ]) {
    let receivedState;
    const controller = new AuthController({
      getVkPkceVerifier: () => undefined,
      handleCallback: async (provider, code, state) => {
        receivedState = state;
        return {userId: 'review-user', isNewUser: false};
      },
    }, {createMobileAuthCode: async () => 'one-time-code', getCookieName: () => 'session'});
    let redirect;
    await controller.handleAuthRequest('apple', {code: 'oauth-code', state}, {headers: {}}, {
      append: () => {}, redirect: value => {redirect = value;},
    });
    assert.equal(receivedState, expectedState);
    assert.equal(new URL(redirect).protocol, `${scheme}:`);
    assert.equal(new URL(redirect).searchParams.get('code'), 'one-time-code');
  }
});

test('provider errors also return to the right app', async () => {
  const controller = new AuthController({}, {getCookieName: () => 'session'});
  let redirect;
  await controller.handleAuthRequest('apple', {error: 'access_denied', state: 'iosapp:ios:nonce'}, {headers: {}}, {
    append: () => {}, redirect: value => {redirect = value;},
  });
  assert.equal(new URL(redirect).protocol, 'site.whoisit.app:');
  assert.equal(new URL(redirect).searchParams.get('error'), 'access_denied');
});
