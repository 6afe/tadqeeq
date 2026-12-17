#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const t = require('../src/index.cjs');

const [cmd, ...args] = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};

function usage() {
  console.log(`tadqeeq (تدقيق) — Arabic localization QA

Usage:
  tadqeeq audit <ar.json> [--source en.json]   audit a catalog (exit 1 on errors)
  tadqeeq pseudo "<arabic string>"             pseudo-localize for layout stress-testing
  tadqeeq plural <count>                       CLDR Arabic plural category for a count`);
}

try {
  if (cmd === 'audit') {
    const file = args[0];
    if (!file) { usage(); process.exit(1); }
    const catalog = JSON.parse(fs.readFileSync(file, 'utf8'));
    const sourceFile = opt('source');
    const source = sourceFile ? JSON.parse(fs.readFileSync(sourceFile, 'utf8')) : undefined;
    const report = t.auditCatalog(catalog, { source });
    for (const f of report.findings) {
      console.log(`${f.severity === 'error' ? '✖' : '⚠'} [${f.rule}] ${f.key}: ${f.message}${f.fix ? ` — fix: ${f.fix}` : ''}`);
    }
    console.log(`\n${report.stats.keys} keys, ${report.stats.errorCount} errors, ${report.stats.warningCount} warnings`);
    process.exit(report.ok ? 0 : 1);
  } else if (cmd === 'pseudo') {
    console.log(t.pseudoLocalize(args.join(' ')));
  } else if (cmd === 'plural') {
    const n = Number(args[0]);
    console.log(`${n} -> ${t.pluralCategory(n)}`);
  } else {
    usage();
    process.exit(cmd === '--help' || cmd === '-h' ? 0 : 1);
  }
} catch (err) {
  console.error('tadqeeq:', err.message);
  process.exit(1);
}
