const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, verify } = require('node:crypto');
const { ApnsService } = require('../dist/notifications/apns.service');

test('legacy and new installs retain separate alert and VoIP topics', async () => {
  const stored = [];
  const prisma = {
    iosPushToken: { upsert: async row => stored.push(row) },
    iosVoipPushToken: { upsert: async row => stored.push(row) },
  };
  const service = new ApnsService(prisma);
  await service.registerToken('old-user', 'a'.repeat(64), 'production');
  await service.registerVoipToken('new-user', 'b'.repeat(64), 'sandbox', 'site.whoisit.app');
  assert.equal(stored[0].create.bundleId, 'eye.whoisit');
  assert.equal(stored[1].update.bundleId, 'site.whoisit.app');
  assert.equal(service.topicFor('eye.whoisit', 'voip'), 'eye.whoisit.voip');
  assert.equal(service.topicFor('site.whoisit.app', 'voip'), 'site.whoisit.app.voip');
  assert.equal(service.topicFor('site.whoisit.app', 'alert'), 'site.whoisit.app');
  await assert.rejects(service.registerToken('u', 'c'.repeat(64), 'production', 'eye.cine'));
  await assert.rejects(service.registerToken('u', 'c'.repeat(64), 'production', {}));
});

test('mixed token fanout carries the topic through environment retry', async () => {
  const service = new ApnsService({iosPushToken: {findMany: async () => [
    {token: 'old', environment: 'production', bundleId: 'eye.whoisit'},
    {token: 'new', environment: 'sandbox', bundleId: 'site.whoisit.app'},
  ], updateMany: async () => {}}});
  service.isConfigured = () => true;
  const sent = [];
  service.send = async (...args) => {
    sent.push(args);
    if (args[0] === 'new' && args[2] === 'sandbox') throw new Error('test mismatch');
  };
  service.isEnvironmentMismatch = () => true;
  await service.notifyMissedCall('user', 'call', {displayName: 'Test'});
  assert.equal(sent.find(a => a[0] === 'old')[4], 'eye.whoisit');
  assert.deepEqual(sent.filter(a => a[0] === 'new').map(a => [a[2], a[4]]), [
    ['sandbox', 'site.whoisit.app'], ['production', 'site.whoisit.app'],
  ]);
});

test('APNs ES256 JWT uses a valid 64-byte JOSE signature', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const service = new ApnsService({});
  service.getPrivateKey = () => privateKey;
  service.requireEnv = name => name === 'APNS_TEAM_ID' ? 'TEAM' : 'KEY';
  const [header, payload, signature] = service.getProviderToken().split('.');
  const bytes = Buffer.from(signature, 'base64url');
  assert.equal(bytes.length, 64);
  assert.equal(verify('sha256', Buffer.from(`${header}.${payload}`),
    {key: publicKey, dsaEncoding: 'ieee-p1363'}, bytes), true);
});
