# tadqeeq · تدقيق

**Arabic localization QA** for games and apps. Generic i18n linters check
that keys exist; Arabic breaks in ways they don't see:

- **Six plural forms**, not two — a catalog with only `one`/`other` reads
  wrong for 0, 2, 5 and 20.
- **Placeholders jump sides** without bidi isolation when the substituted
  value is Latin text or a number.
- Latin `,` `?` `;` inside Arabic sentences, presentation-form characters
  pasted from PDFs, bidi-override controls, mixed digit systems.
- Strings that **expand past their UI box** compared with the source.

tadqeeq audits an Arabic catalog for exactly these failures, in CI, with
the fix named for each finding. Zero dependencies, ESM + CJS, TypeScript
types, CLI.

## Install

```sh
npm install tadqeeq
```

## Usage

```js
import { auditCatalog, pseudoLocalize, pluralCategory } from 'tadqeeq';

const ar = {
  coins: { one: 'عملة واحدة', other: 'لديك {count} عملة' },
  welcome: 'مرحباً, {name}?',
  play: 'العب الآن',
};
const en = { coins: { one: '1 coin', other: 'You have {count} coins' }, welcome: 'Welcome, {name}?', play: 'Play now' };
const report = auditCatalog(ar, { source: en });
for (const f of report.findings) console.log(`${f.severity} [${f.rule}] ${f.key}: ${f.message}`);
console.log('ok:', report.ok, report.stats);
console.log('plural 2,5,20,100 ->', [2,5,20,100].map(pluralCategory).join(', '));
console.log('pseudo:', pseudoLocalize('لديك {count} عملة'));
```

Output (actually run):

```
error [plural-incomplete] coins: missing Arabic plural form "zero" (needed for counts like 0); Arabic has six forms, English has two
error [plural-incomplete] coins: missing Arabic plural form "two" (needed for counts like 2); Arabic has six forms, English has two
error [plural-incomplete] coins: missing Arabic plural form "few" (needed for counts like 5); Arabic has six forms, English has two
error [plural-incomplete] coins: missing Arabic plural form "many" (needed for counts like 20); Arabic has six forms, English has two
warning [bidi-unsafe-placeholder] coins.other: placeholder {count} is not bidi-isolated; a Latin/number value may render on the wrong side
warning [latin-comma] welcome: Latin comma "," inside Arabic text
warning [latin-question-mark] welcome: Latin "?" inside Arabic text
warning [bidi-unsafe-placeholder] welcome: placeholder {name} is not bidi-isolated; a Latin/number value may render on the wrong side
ok: false { keys: 3, strings: 4, pluralKeys: 1, errorCount: 4, warningCount: 4 }
plural 2,5,20,100 -> two, few, many, other
pseudo: ⟦لَــديك ⁨{count}⁩ عَــملة⟧
```

## CLI (CI gate)

```sh
npx tadqeeq audit locales/ar.json --source locales/en.json   # exit 1 on errors
npx tadqeeq pseudo "لديك {count} عملة"
npx tadqeeq plural 5
```

## Catalog format

```json
{
  "play": "العب الآن",
  "coins": {
    "zero": "لا عملات",
    "one": "عملة واحدة",
    "two": "عملتان",
    "few": "⁨{count}⁩ عملات",
    "many": "⁨{count}⁩ عملةً",
    "other": "⁨{count}⁩ عملة"
  }
}
```

## API

- `auditCatalog(catalog, { source, maxLength, maxExpansion })` →
  `{ ok, errors, warnings, findings, stats }`
- `auditString(key, str, options)` — single-string rules
- `pluralCategory(n)` — CLDR Arabic: `zero one two few many other`
- `requiredForms()` — the six forms with example counts
- `pseudoLocalize(str, { expand })` — tatweel-stretched, harakat-added,
  marker-wrapped string to stress-test layout before translation QA
- `estimateExpansion(source, translation)` — UI width ratio estimate
- `checkGlyphCoverage(text, charset)` — will the font even have these
  glyphs? Presets `basic-arabic`, `arabic-supplement`, or your own ranges/Set
- `extractPlaceholders(str)`

Rules: `plural-incomplete`, `plural-identical`, `placeholder-mismatch`,
`missing-key`, `extra-key`, `untranslated`, `empty`, `bidi-unsafe-placeholder`,
`bidi-override`, `presentation-forms`, `latin-comma`, `latin-question-mark`,
`latin-semicolon`, `positional-placeholder`, `mixed-digits`, `expansion`,
`too-long`, `edge-whitespace`, `double-space`, `no-arabic`.

## License

MIT © Mohammed Alshehri (6afe)
