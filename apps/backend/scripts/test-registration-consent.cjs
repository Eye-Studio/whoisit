// Run after `pnpm --filter backend build`; no database or network access.
const assert = require('node:assert/strict');
const { AuthService } = require('../dist/auth/auth.service');

(async () => {
  const service = Object.create(AuthService.prototype);
  const writes = [];
  service.prisma = { user: { update: async (args) => { writes.push(args); return args.data; } } };
  const valid = { version: '2026-11-06', personalData: true, adult: true, marketing: false };
  for (const invalid of [null, {}, { ...valid, personalData: false },
    { ...valid, adult: false }, { ...valid, marketing: 'true' },
    { ...valid, personalData: 'true' }, { ...valid, version: 'old' }]) {
    await assert.rejects(() => service.acceptRegistrationConsent('test-user', invalid));
  }
  assert.equal(writes.length, 0, 'Invalid requests must never write consent');
  const declined = await service.acceptRegistrationConsent('test-user', valid);
  assert.equal(declined.marketingConsent, false, 'Marketing must be optional');
  assert.equal(declined.registrationConsentVersion, valid.version);
  assert.ok(declined.adultConfirmedAt instanceof Date);
  assert.equal(declined.personalDataConsentAt, declined.termsAcceptedAt);
  const accepted = await service.acceptRegistrationConsent('test-user', { ...valid, marketing: true });
  assert.equal(accepted.marketingConsent, true);
  assert.equal(writes[1].where.id, 'test-user');
  console.log('PASS: required consents, strict booleans, version, optional marketing, timestamps and user scope');
})().catch(error => { console.error(error); process.exitCode = 1; });
