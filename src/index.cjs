'use strict';

/**
 * tadqeeq (تدقيق) — Arabic localization QA for games and apps.
 *
 * Generic i18n linters check that keys exist. Arabic breaks in specific
 * ways they don't see: six plural forms (not two), placeholders that
 * jump to the wrong side of the sentence without bidi isolation, Latin
 * punctuation inside Arabic text, presentation-form characters pasted
 * from PDFs, strings that expand past their UI box. tadqeeq audits an
 * Arabic catalog for exactly those failures, in CI, with fixes named.
 *
 * Catalog format: { key: "string" | { zero, one, two, few, many, other } }
 * Placeholders: {name} style.
 */

const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const PLURAL_EXAMPLES = { zero: 0, one: 1, two: 2, few: 5, many: 20, other: 100 };

/** CLDR cardinal plural category for Arabic. */
function pluralCategory(n) {
  if (!Number.isFinite(n)) throw new RangeError('pluralCategory expects a finite number');
  if (!Number.isInteger(n)) return 'other';
  const abs = Math.abs(n);
  if (abs === 0) return 'zero';
  if (abs === 1) return 'one';
  if (abs === 2) return 'two';
  const mod100 = abs % 100;
  if (mod100 >= 3 && mod100 <= 10) return 'few';
  if (mod100 >= 11 && mod100 <= 99) return 'many';
  return 'other';
}

/** The six forms an Arabic pluralized string needs, with example counts. */
function requiredForms() {
  return PLURAL_CATEGORIES.map((category) => ({ category, example: PLURAL_EXAMPLES[category] }));
}

const PLACEHOLDER_RE = /\{([^{}]+)\}/g;
function extractPlaceholders(str) {
  if (typeof str !== 'string') return [];
  return [...str.matchAll(PLACEHOLDER_RE)].map((m) => m[1].trim());
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const FSI = '\u2068';
const PDI = '\u2069';

function finding(key, rule, severity, message, fix) {
  return { key, rule, severity, message, ...(fix ? { fix } : {}) };
}

/** Audit one Arabic string. Returns findings[]. */
function auditString(key, str, options = {}) {
  const findings = [];
  const push = (rule, severity, message, fix) => findings.push(finding(key, rule, severity, message, fix));

  if (typeof str !== 'string') {
    push('not-a-string', 'error', `value is ${typeof str}, expected a string or plural object`);
    return findings;
  }
  if (str.trim() === '') {
    push('empty', 'error', 'string is empty');
    return findings;
  }
  if (str !== str.trim()) push('edge-whitespace', 'warning', 'leading/trailing whitespace usually breaks UI alignment');
  if (/ {2,}/.test(str)) push('double-space', 'warning', 'double space inside string');
  if (/[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(str)) {
    push('presentation-forms', 'error',
      'contains Arabic presentation-form characters (often pasted from a PDF); renderers shape normal letters themselves',
      'replace with standard Arabic letters (U+0600–U+06FF)');
  }
  if (/[\u202A-\u202E]/.test(str)) {
    push('bidi-override', 'error', 'contains bidi override controls (U+202A–U+202E), a classic source of scrambled UI and spoofing');
  }
  // Unbalanced braces / placeholder syntax
  const opens = (str.match(/\{/g) || []).length;
  const closes = (str.match(/\}/g) || []).length;
  if (opens !== closes) push('unbalanced-braces', 'error', `unbalanced braces: ${opens} "{" vs ${closes} "}"`);
  for (const ph of extractPlaceholders(str)) {
    if (/^\d+$/.test(ph)) {
      push('positional-placeholder', 'warning',
        `positional placeholder {${ph}} forces English word order; Arabic often needs the value elsewhere`,
        'use a named placeholder like {count}');
    }
  }
  const hasArabic = ARABIC_RE.test(str);
  if (hasArabic) {
    // Latin punctuation inside Arabic text
    if (/[^\d],/.test(str) || /,$/.test(str)) {
      push('latin-comma', 'warning', 'Latin comma "," inside Arabic text', 'use Arabic comma "،"');
    }
    if (str.includes('?')) push('latin-question-mark', 'warning', 'Latin "?" inside Arabic text', 'use "؟"');
    if (str.includes(';')) push('latin-semicolon', 'warning', 'Latin ";" inside Arabic text', 'use "؛"');
    // Bidi-unsafe placeholders: a placeholder touching Arabic text or
    // sentence punctuation without FSI/PDI isolation can render on the
    // wrong side when the substituted value is Latin/numbers.
    for (const match of str.matchAll(PLACEHOLDER_RE)) {
      const before = str[match.index - 1] || '';
      const after = str[match.index + match[0].length] || '';
      const isolated = before === FSI && after === PDI;
      if (!isolated && options.bidiIsolation !== false) {
        push('bidi-unsafe-placeholder', 'warning',
          `placeholder {${match[1].trim()}} is not bidi-isolated; a Latin/number value may render on the wrong side`,
          `wrap it: ${FSI}{${match[1].trim()}}${PDI} (U+2068 … U+2069)`);
      }
    }
    // Mixed digit systems
    if (/[0-9]/.test(str) && /[\u0660-\u0669]/.test(str)) {
      push('mixed-digits', 'warning', 'mixes Western (0-9) and Arabic-Indic (٠-٩) digits in one string');
    }
  } else if (/[A-Za-z]{3,}/.test(str) && options.allowLatin !== true) {
    push('no-arabic', 'warning', 'string contains no Arabic characters — untranslated?');
  }
  if (options.maxLength && [...str].length > options.maxLength) {
    push('too-long', 'warning', `length ${[...str].length} exceeds budget ${options.maxLength} characters`);
  }
  return findings;
}

function isPluralObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) &&
    PLURAL_CATEGORIES.some((c) => c in v);
}

/**
 * Audit an Arabic catalog, optionally against a source (e.g. English)
 * catalog for placeholder/key/expansion checks.
 * options: { source, maxLength, maxExpansion=1.6, bidiIsolation }
 * Returns { ok, errors, warnings, findings, stats }.
 */
function auditCatalog(catalog, options = {}) {
  if (catalog === null || typeof catalog !== 'object') throw new TypeError('catalog must be an object');
  const source = options.source || null;
  const findings = [];
  const maxExpansion = options.maxExpansion ?? 1.6;
  let strings = 0;
  let pluralKeys = 0;

  const checkAgainstSource = (key, arStr, srcStr) => {
    if (typeof srcStr !== 'string' || typeof arStr !== 'string') return;
    const arPh = extractPlaceholders(arStr).sort();
    const srcPh = extractPlaceholders(srcStr).sort();
    if (JSON.stringify(arPh) !== JSON.stringify(srcPh)) {
      findings.push(finding(key, 'placeholder-mismatch', 'error',
        `placeholders {${arPh.join('}, {')}} do not match source {${srcPh.join('}, {')}}`));
    }
    if (arStr === srcStr && /[A-Za-z]{3,}/.test(arStr)) {
      findings.push(finding(key, 'untranslated', 'warning', 'identical to source string'));
    }
    const ratio = estimateExpansion(srcStr, arStr).ratio;
    if (ratio > maxExpansion && [...srcStr].length >= 8) {
      findings.push(finding(key, 'expansion', 'warning',
        `Arabic is ${ratio.toFixed(2)}x the source length (budget ${maxExpansion}x) — check the UI box`));
    }
  };

  for (const [key, value] of Object.entries(catalog)) {
    const srcValue = source ? source[key] : undefined;
    if (source && !(key in source)) {
      findings.push(finding(key, 'extra-key', 'warning', 'key not present in source catalog'));
    }
    if (isPluralObject(value)) {
      pluralKeys++;
      for (const { category, example } of requiredForms()) {
        if (!(category in value)) {
          findings.push(finding(key, 'plural-incomplete', 'error',
            `missing Arabic plural form "${category}" (needed for counts like ${example}); Arabic has six forms, English has two`,
            `add a "${category}" form`));
        } else {
          strings++;
          findings.push(...auditString(`${key}.${category}`, value[category], options));
        }
      }
      const forms = PLURAL_CATEGORIES.filter((c) => typeof value[c] === 'string');
      const unique = new Set(forms.map((c) => value[c]));
      if (forms.length === 6 && unique.size === 1) {
        findings.push(finding(key, 'plural-identical', 'warning',
          'all six plural forms are identical — counts like 2 and 5 will read wrong'));
      }
      const srcStr = isPluralObject(srcValue) ? srcValue.other : srcValue;
      if (typeof value.other === 'string') checkAgainstSource(key, value.other, srcStr);
    } else {
      strings++;
      findings.push(...auditString(key, value, options));
      checkAgainstSource(key, value, srcValue);
    }
  }
  if (source) {
    for (const key of Object.keys(source)) {
      if (!(key in catalog)) {
        findings.push(finding(key, 'missing-key', 'error', 'key present in source but missing in Arabic catalog'));
      }
    }
  }
  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warning');
  return {
    ok: errors.length === 0,
    errors, warnings, findings,
    stats: { keys: Object.keys(catalog).length, strings, pluralKeys, errorCount: errors.length, warningCount: warnings.length },
  };
}

/**
 * Rough UI-width estimate. Arabic glyphs are wider on average than Latin
 * at the same font size; diacritics add height, not width.
 */
function estimateExpansion(source, translation) {
  const width = (s) => {
    let w = 0;
    for (const ch of s) {
      if (/[\u064B-\u0652\u0670]/.test(ch)) continue; // harakat: zero width
      if (ARABIC_RE.test(ch)) w += 1.15;
      else if (ch === ' ') w += 0.5;
      else w += 1;
    }
    return w;
  };
  const sourceWidth = width(source);
  const translationWidth = width(translation);
  return {
    sourceWidth: Math.round(sourceWidth * 100) / 100,
    translationWidth: Math.round(translationWidth * 100) / 100,
    ratio: sourceWidth === 0 ? 0 : Math.round((translationWidth / sourceWidth) * 100) / 100,
  };
}

/**
 * Pseudo-localize an Arabic string to stress-test layout before real
 * translation QA: lengthens words with tatweel (ـ), adds harakat, wraps
 * in markers, and bidi-isolates placeholders. If the UI survives this,
 * it survives real Arabic.
 * options: { expand=0.4, markers=true }
 */
function pseudoLocalize(str, options = {}) {
  const expand = options.expand ?? 0.4;
  const placeholders = [];
  let work = str.replace(PLACEHOLDER_RE, (m) => {
    placeholders.push(m);
    return `\uE000${placeholders.length - 1}\uE001`;
  });
  work = work.split(/(\s+)/).map((token) => {
    if (!ARABIC_RE.test(token)) return token;
    const letters = [...token].filter((c) => ARABIC_RE.test(c)).length;
    const stretch = Math.max(1, Math.round(letters * expand));
    // Insert tatweel after the first joining letter, add a fatha for height stress.
    return token.replace(/([\u0627-\u064A])/, `$1\u064E${'ـ'.repeat(stretch)}`);
  }).join('');
  work = work.replace(/\uE000(\d+)\uE001/g, (_, i) => `${FSI}${placeholders[+i]}${PDI}`);
  return options.markers === false ? work : `⟦${work}⟧`;
}

const CHARSETS = {
  'basic-arabic': [[0x0600, 0x06ff]],
  'arabic-supplement': [[0x0600, 0x06ff], [0x0750, 0x077f], [0x08a0, 0x08ff]],
  'latin-basic': [[0x0020, 0x007e]],
};

/**
 * Check that every character of `text` is covered by a font charset —
 * preset name, array of [lo, hi] code-point ranges, or a Set of chars.
 * Returns { ok, missing: [{char, codePoint}] }.
 */
function checkGlyphCoverage(text, charset = 'basic-arabic') {
  let covered;
  if (typeof charset === 'string') {
    const ranges = CHARSETS[charset];
    if (!ranges) throw new Error(`unknown charset "${charset}"; known: ${Object.keys(CHARSETS).join(', ')}`);
    covered = (cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
  } else if (Array.isArray(charset)) {
    covered = (cp) => charset.some(([lo, hi]) => cp >= lo && cp <= hi);
  } else if (charset instanceof Set) {
    covered = (cp, ch) => charset.has(ch);
  } else {
    throw new TypeError('charset must be a preset name, range array, or Set');
  }
  const missing = [];
  const seen = new Set();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (/\s/.test(ch) || /[0-9A-Za-z{}]/.test(ch)) continue;
    if (!covered(cp, ch) && !seen.has(ch)) {
      seen.add(ch);
      missing.push({ char: ch, codePoint: 'U+' + cp.toString(16).toUpperCase().padStart(4, '0') });
    }
  }
  return { ok: missing.length === 0, missing };
}

module.exports = {
  PLURAL_CATEGORIES, pluralCategory, requiredForms,
  extractPlaceholders, auditString, auditCatalog,
  estimateExpansion, pseudoLocalize, checkGlyphCoverage,
};
module.exports.default = auditCatalog;
