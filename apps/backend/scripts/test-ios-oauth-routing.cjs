const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthController } = require('../dist/auth/auth.controller');
const { AuthService } = require('../dist/auth/auth.service');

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

test('VK receives the original OAuth state, independently of normalized linking state', async () => {
  for (const state of ['ios:nonce', 'iosapp:ios:nonce', 'iosapp:ioslink:signed-value']) {
    let args;
    const controller = new AuthController({
      getVkPkceVerifier: () => 'test-verifier',
      clearVkPkceCookie: () => 'clear',
      handleCallback: async (...values) => {
        args = values;
        return { userId: 'review-user', isNewUser: false };
      },
    }, { createMobileAuthCode: async () => 'one-time-code', getCookieName: () => 'session' });
    await controller.handleAuthRequest('vk', { code: 'code', device_id: 'device', state }, { headers: {} }, {
      append: () => {}, redirect: () => {},
    });
    assert.equal(args[2], state.replace(/^iosapp:/, ''));
    assert.equal(args[6], state);
    assert.equal(args[3], 'test-verifier');
    assert.equal(args[4], 'device');
  }
});

test('service exchanges VK code with unmodified provider state', async () => {
  const service = new AuthService({});
  let parsedState;
  let exchangedState;
  const stopBeforeProfileWrite = new Error('stop before profile write');
  service.parseState = state => { parsedState = state; };
  service.exchangeCode = async (provider, code, state) => {
    exchangedState = state;
    throw stopBeforeProfileWrite;
  };
  await assert.rejects(service.handleCallback('vk', 'code', 'ios:nonce', 'verifier', 'device', undefined, 'iosapp:ios:nonce'),
    error => error === stopBeforeProfileWrite);
  assert.equal(parsedState, 'ios:nonce');
  assert.equal(exchangedState, 'iosapp:ios:nonce');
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
