const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');

test('page and service worker load the same file versions', () => {
  const v = /const V = '(\d+)'/.exec(read('sw.js'))[1];
  const refs = [...read('index.html').matchAll(/(?:src|href)="([\w./-]+\.(?:js|css))(\?v=\d+)?"/g)];
  assert.ok(refs.length > 5);
  for (const [, file, q] of refs) {
    assert.equal(q, '?v=' + v, file);
    assert.ok(read('sw.js').includes(`'${file}?v=' + V`), file + ' missing from sw.js');
  }
});
