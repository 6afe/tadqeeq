'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const t = require('../src/index.cjs');

test('Arabic CLDR plural categories', () => {
  const cases = [[0, 'zero'], [1, 'one'], [2, 'two'], [3, 'few'], [10, 'few'],
    [11, 'many'], [99, 'many'], [100, 'other'], [102, 'other'], [103, 'few'],
    [111, 'many'], [1000, 'other'], [1.5, 'other']];
  for (const [n, cat] of cases) assert.equal(t.pluralCategory(n), cat, `n=${n}`);
  // cross-check against the platform CLDR data
  const rules = new Intl.PluralRules('ar');
  for (let n = 0; n <= 250; n++) assert.equal(t.pluralCategory(n), rules.select(n), `n=${n}`);
});

test('incomplete plural object is an error naming the missing forms', () => {
  const report = t.auditCatalog({
    coins: { one: 'عملة واحدة', other: '{count} عملة' },
  });
  assert.equal(report.ok, false);
  const missing = report.errors.filter((f) => f.rule === 'plural-incomplete');
  assert.equal(missing.length, 4); // zero, two, few, many
  assert.match(missing[0].message, /zero/);
});

test('complete six-form catalog passes', () => {
  const report = t.auditCatalog({
    coins: {
      zero: 'لا عملات', one: 'عملة واحدة', two: 'عملتان',
      few: '⁨{count}⁩ عملات', many: '⁨{count}⁩ عملةً', other: '⁨{count}⁩ عملة',
    },
    play: 'العب الآن',
  });
  assert.equal(report.ok, true);
  assert.equal(report.stats.pluralKeys, 1);
});

test('placeholder mismatch vs source is an error', () => {
  const report = t.auditCatalog(
    { welcome: 'مرحباً {name}، لديك {coins} عملة' },
    { source: { welcome: 'Welcome {name}, you have {gems} gems' } }
  );
  assert.ok(report.errors.some((f) => f.rule === 'placeholder-mismatch'));
});

test('missing and extra keys vs source', () => {
  const report = t.auditCatalog(
    { a: 'مرحباً', extra: 'زائد' },
    { source: { a: 'Hello', b: 'Bye' } }
  );
  assert.ok(report.errors.some((f) => f.rule === 'missing-key' && f.key === 'b'));
  assert.ok(report.warnings.some((f) => f.rule === 'extra-key'));
});

test('bidi-unsafe placeholder warning, isolated one passes', () => {
  const unsafe = t.auditString('k', 'لديك {count} عملة');
  assert.ok(unsafe.some((f) => f.rule === 'bidi-unsafe-placeholder'));
  const safe = t.auditString('k', 'لديك ⁨{count}⁩ عملة');
  assert.ok(!safe.some((f) => f.rule === 'bidi-unsafe-placeholder'));
});

test('latin punctuation, presentation forms, bidi overrides flagged', () => {
  assert.ok(t.auditString('k', 'مرحباً, كيف حالك?').some((f) => f.rule === 'latin-comma'));
  assert.ok(t.auditString('k', 'مرحباً, كيف حالك?').some((f) => f.rule === 'latin-question-mark'));
  assert.ok(t.auditString('k', 'ﺍﻟﺴﻼﻡ').some((f) => f.rule === 'presentation-forms'));
  assert.ok(t.auditString('k', 'مرحباً\u202Eabc').some((f) => f.rule === 'bidi-override'));
  assert.equal(t.auditString('k', 'مرحباً، كيف حالك؟').length, 0);
});

test('untranslated, empty, positional placeholder, mixed digits', () => {
  const report = t.auditCatalog(
    { a: 'Settings', b: '', c: 'لديك {0} عملة', d: 'العدد 5 و٥' },
    { source: { a: 'Settings', b: 'x', c: 'You have {0} coins', d: 'n' } }
  );
  const rules = report.findings.map((f) => f.rule);
  assert.ok(rules.includes('untranslated'));
  assert.ok(rules.includes('empty'));
  assert.ok(rules.includes('positional-placeholder'));
  assert.ok(rules.includes('mixed-digits'));
});

test('expansion estimation and warning', () => {
  const est = t.estimateExpansion('Play', 'العب الآن واستمتع بالمغامرة');
  assert.ok(est.ratio > 2);
  const report = t.auditCatalog(
    { play: 'العب الآن واستمتع بالمغامرة الكبيرة' },
    { source: { play: 'Play now and enjoy' }, maxExpansion: 1.3 }
  );
  assert.ok(report.warnings.some((f) => f.rule === 'expansion'));
});

test('pseudoLocalize lengthens, marks, isolates placeholders', () => {
  const out = t.pseudoLocalize('لديك {count} عملة');
  assert.ok(out.startsWith('⟦') && out.endsWith('⟧'));
  assert.ok(out.includes('ـ')); // tatweel stretch
  assert.ok(out.includes('⁨{count}⁩')); // bidi-isolated placeholder preserved
  assert.ok([...out].length > [...'لديك {count} عملة'].length);
});

test('glyph coverage', () => {
  assert.equal(t.checkGlyphCoverage('مرحباً بالعالم', 'basic-arabic').ok, true);
  const missing = t.checkGlyphCoverage('مرحباً پ', 'basic-arabic');
  // پ U+067E is inside basic Arabic block; use a supplement char instead
  const missing2 = t.checkGlyphCoverage('نص ࢠ', 'basic-arabic');
  assert.equal(missing2.ok, false);
  assert.equal(missing2.missing[0].codePoint, 'U+08A0');
  assert.equal(t.checkGlyphCoverage('نص ࢠ', 'arabic-supplement').ok, true);
  assert.throws(() => t.checkGlyphCoverage('x', 'nope'), /unknown charset/);
});

test('extractPlaceholders', () => {
  assert.deepEqual(t.extractPlaceholders('Hi {name}, {count} coins'), ['name', 'count']);
  assert.deepEqual(t.extractPlaceholders('no placeholders'), []);
});

test('CLI audit exits 1 on errors, 0 when clean', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tadqeeq-'));
  const bad = path.join(dir, 'ar.json');
  fs.writeFileSync(bad, JSON.stringify({ coins: { one: 'عملة', other: 'عملات' } }));
  const bin = path.join(__dirname, '..', 'bin', 'tadqeeq.js');
  const res = spawnSync(process.execPath, [bin, 'audit', bad], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /plural-incomplete/);
  const good = path.join(dir, 'good.json');
  fs.writeFileSync(good, JSON.stringify({ play: 'العب' }));
  const res2 = spawnSync(process.execPath, [bin, 'audit', good], { encoding: 'utf8' });
  assert.equal(res2.status, 0);
  const plural = execFileSync(process.execPath, [bin, 'plural', '5'], { encoding: 'utf8' });
  assert.match(plural, /5 -> few/);
});

test('ESM entry', async () => {
  const esm = await import('../src/index.mjs');
  assert.equal(typeof esm.auditCatalog, 'function');
  assert.equal(esm.default, esm.auditCatalog);
});
