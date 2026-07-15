/**
 * 🔒 security-gate (phases.md 1.7.1.2) — a zero-dependency CI gate for the guardrails that ESLint
 * does not already enforce. It fails the build (exit 1) on any of:
 *
 *   1. `console.log(` inside packages/core/src   — rules.md §1: no logging on the crypto side.
 *                                                   (console.warn/error are allowed; log is not.)
 *   2. `dangerouslySetInnerHTML` anywhere in src  — rules.md §1: banned outright.
 *   3. a bare `any` type (`: any`, `as any`, `<any>`, `any[]`) with NO reason comment on the line
 *                                                 — rules.md §1: `any` needs a reason + task ref.
 *
 * This is a belt to ESLint's braces: `lint --max-warnings 0` catches these in the normal case, but
 * the gate runs even if someone disables a rule file-wide, and it is trivially auditable on its own.
 * Deliberately no dependencies and no config — it must run in a bare CI step before install races.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage', 'playwright-report', 'test-results', 'graphify-out']);
const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** All source files under a directory, recursively, minus build output and vendored code. */
function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return; // directory may not exist in a partial checkout — not a gate failure
  }
  for (const name of entries) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      yield* walk(full);
    } else if (CODE_EXT.test(name)) {
      yield full;
    }
  }
}

/**
 * Return the file as an array of CODE-ONLY lines: comment bodies (both `//` and `/* … *\/`) and
 * string/template literal CONTENTS are blanked to spaces, newlines preserved so line numbers hold.
 * This is what stops the gate matching a banned word that only appears inside a comment explaining
 * why we DON'T use it, or inside a test-fixture string.
 */
function codeLines(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  // states: 0 code, 1 line-comment, 2 block-comment, 3 '…' , 4 "…" , 5 `…`
  let state = 0;
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === '\n') {
      out += '\n';
      if (state === 1 || state === 3 || state === 4) state = 0; // // and '…"/" end at newline
      i++;
      continue;
    }
    if (state === 0) {
      if (c === '/' && c2 === '/') { state = 1; out += '  '; i += 2; continue; }
      if (c === '/' && c2 === '*') { state = 2; out += '  '; i += 2; continue; }
      if (c === "'") { state = 3; out += ' '; i++; continue; }
      if (c === '"') { state = 4; out += ' '; i++; continue; }
      if (c === '`') { state = 5; out += ' '; i++; continue; }
      out += c; i++; continue;
    }
    if (state === 2) {
      if (c === '*' && c2 === '/') { state = 0; out += '  '; i += 2; continue; }
      out += ' '; i++; continue;
    }
    // inside a string/template or line comment: blank it, but honour escapes in strings
    if ((state === 3 || state === 4 || state === 5) && c === '\\') { out += '  '; i += 2; continue; }
    if (state === 3 && c === "'") { state = 0; out += ' '; i++; continue; }
    if (state === 4 && c === '"') { state = 0; out += ' '; i++; continue; }
    if (state === 5 && c === '`') { state = 0; out += ' '; i++; continue; }
    out += ' '; i++;
  }
  return out.split('\n');
}

const ANY_PATTERNS = [/:\s*any\b/, /\bas\s+any\b/, /<\s*any\s*>/, /\bany\s*\[\s*\]/];

const violations = [];
function fail(file, lineNo, rule, text) {
  violations.push({ file: relative(ROOT, file), lineNo, rule, text: text.trim().slice(0, 120) });
}

const CORE_SRC = join(ROOT, 'packages/core/src');
const SRC_ROOTS = [join(ROOT, 'packages/core/src'), join(ROOT, 'apps/extension/src'), join(ROOT, 'apps/extension/e2e')];

for (const srcRoot of SRC_ROOTS) {
  for (const file of walk(srcRoot)) {
    const inCore = file.startsWith(CORE_SRC);
    const src = readFileSync(file, 'utf8');
    const raw = src.split('\n'); // original text, for the reason-comment check + reporting
    const code = codeLines(src); // comments + string contents blanked out
    code.forEach((codeLine, idx) => {
      const lineNo = idx + 1;
      const original = raw[idx] ?? '';

      // 1. console.log in the crypto core.
      if (inCore && /\bconsole\s*\.\s*log\s*\(/.test(codeLine)) {
        fail(file, lineNo, 'console.log in packages/core', original);
      }

      // 2. dangerouslySetInnerHTML anywhere.
      if (/dangerouslySetInnerHTML/.test(codeLine)) {
        fail(file, lineNo, 'dangerouslySetInnerHTML', original);
      }

      // 3. bare `any` with no reason comment on the line (rules.md: needs reason + task ref).
      const hasReasonComment = original.includes('//');
      if (!hasReasonComment && ANY_PATTERNS.some((re) => re.test(codeLine))) {
        fail(file, lineNo, 'bare `any` type (needs reason + task ref)', original);
      }
    });
  }
}

if (violations.length > 0) {
  console.error(`\n🔒 security-gate FAILED — ${violations.length} violation(s):\n`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.lineNo}  [${v.rule}]`);
    console.error(`      ${v.text}`);
  }
  console.error('\nEach is a rules.md §1 guardrail. Fix the code — do not weaken the gate.\n');
  process.exit(1);
}

console.log('🔒 security-gate passed — no forbidden patterns in source.');
