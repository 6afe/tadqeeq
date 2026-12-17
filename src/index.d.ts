export declare const PLURAL_CATEGORIES: string[];
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
export declare function pluralCategory(n: number): PluralCategory;
export declare function requiredForms(): { category: PluralCategory; example: number }[];
export declare function extractPlaceholders(str: string): string[];

export interface Finding {
  key: string;
  rule: string;
  severity: 'error' | 'warning';
  message: string;
  fix?: string;
}

export type Catalog = Record<string, string | Partial<Record<PluralCategory, string>>>;

export interface AuditOptions {
  source?: Catalog;
  maxLength?: number;
  maxExpansion?: number;
  bidiIsolation?: boolean;
  allowLatin?: boolean;
}

export declare function auditString(key: string, str: string, options?: AuditOptions): Finding[];
export declare function auditCatalog(
  catalog: Catalog,
  options?: AuditOptions
): {
  ok: boolean;
  errors: Finding[];
  warnings: Finding[];
  findings: Finding[];
  stats: { keys: number; strings: number; pluralKeys: number; errorCount: number; warningCount: number };
};

export declare function estimateExpansion(
  source: string,
  translation: string
): { sourceWidth: number; translationWidth: number; ratio: number };

export declare function pseudoLocalize(
  str: string,
  options?: { expand?: number; markers?: boolean }
): string;

export declare function checkGlyphCoverage(
  text: string,
  charset?: string | [number, number][] | Set<string>
): { ok: boolean; missing: { char: string; codePoint: string }[] };

export default auditCatalog;
