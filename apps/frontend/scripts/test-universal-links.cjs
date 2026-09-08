const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const association = JSON.parse(readFileSync(
  join(__dirname, '../public/.well-known/apple-app-site-association'), 'utf8',
));

test('association is served as JSON without SPA fallback', () => {
  const config = readFileSync(join(__dirname, '../nginx/default.conf'), 'utf8');
  const location = config.match(/location = \/\.well-known\/apple-app-site-association \{([^}]+)\}/)?.[1];
  assert.ok(location);
  assert.match(location, /default_type application\/json;/);
  assert.match(location, /try_files \$uri =404;/);
});

// Apple's legacy paths rules are ordered, first-match, and ignore query/fragment.
function opensApp(rules, url) {
  const path = new URL(url, 'https://whoisit.site').pathname;
  for (const rule of rules) {
    const excluded = rule.startsWith('NOT ');
    const pattern = excluded ? rule.slice(4) : rule;
    const regex = new RegExp(`^${pattern.split('*').map(part =>
      part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    if (regex.test(path)) return !excluded;
  }
  return false;
}

test('retain both installed iOS identities', () => {
  assert.deepEqual(association.applinks.details.map(item => item.appID), [
    '7YAKNTR4V3.site.whoisit.app',
    '7YAKNTR4V3.eye.whoisit',
  ]);
});

for (const { appID, paths } of association.applinks.details) {
  test(`${appID}: OAuth stays on the server, before the wildcard`, () => {
    assert.deepEqual(paths.slice(0, 2), ['NOT /auth', 'NOT /auth/*']);
    for (const url of [
      '/auth', '/auth/', '/auth/vk?code=test&state=test',
      '/auth/yandex?code=test', '/auth/google', '/auth/apple',
      '/auth/ios/vk?bundleId=site.whoisit.app', '/auth/vk#error=test',
    ]) assert.equal(opensApp(paths, url), false, url);
  });
  test(`${appID}: existing non-auth deep links remain available`, () => {
    for (const url of ['/u/friend', '/map?focus=a,b', '/', '/author']) {
      assert.equal(opensApp(paths, url), true, url);
    }
  });
}
