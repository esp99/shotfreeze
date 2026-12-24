import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAllowed, notices } from './licence-rules.mjs';

test('licence expressions', () => {
  for (const allowed of ['MIT', 'MIT/Apache-2.0', 'GPL-3.0 OR MIT', '(MIT OR Apache-2.0) AND Unicode-3.0', 'MPL-2.0', 'Apache-2.0 WITH LLVM-exception OR GPL-2.0']) {
    assert.ok(isAllowed(allowed), allowed);
  }
  for (const refused of [undefined, null, '', 'GPL-3.0', 'MIT AND GPL-3.0', 'MIT AND (GPL-3.0 OR LGPL-3.0)', '(MIT', 'MIT GPL-3.0', 'MIT OR', 'Apache-2.0 WITH something', 'SEE LICENSE IN file']) {
    assert.ok(!isAllowed(refused), String(refused));
  }
});

test('a shared text appears once, and MPL packages name their source', () => {
  const one = { name: 'one', version: '1.0.0', licence: 'MIT', source: 'https://example.org/one', texts: ['Shared\r\ntext'] };
  const two = { name: 'two', version: '2.0.0', licence: 'MPL-2.0', source: 'https://example.org/two', texts: ['Shared  text\n', 'Own text'] };
  const text = notices('App licence', [one, two]);
  assert.equal(text.match(/Shared\s+text/g).length, 1);
  assert.match(text, /Licence of one 1\.0\.0, two 2\.0\.0\n\nShared\ntext/);
  assert.match(text, /two 2\.0\.0: https:\/\/example\.org\/two/);
  assert.doesNotMatch(text, /example\.org\/one/);
});
