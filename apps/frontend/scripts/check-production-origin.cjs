const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const assets = path.join(__dirname, '../dist/assets');
for (const file of fs.readdirSync(assets).filter(file => file.endsWith('.js'))) {
  const source = fs.readFileSync(path.join(assets, file), 'utf8');
  assert.ok(!source.includes('http://localhost:3000'), `${file}: development backend leaked into production`);
  assert.ok(!source.includes('popup=yes,width=520,height=720'), `${file}: obsolete popup OAuth flow`);
}
console.log('Production origin checks passed');
