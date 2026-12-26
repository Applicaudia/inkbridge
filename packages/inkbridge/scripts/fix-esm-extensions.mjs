// Post-build fixup for the ESM emit: TypeScript (module ES2020 + Node10
// resolution) emits RELATIVE IMPORT SPECIFIERS VERBATIM — extensionless
// file imports and directory imports. Browsers and bundlers resolve those,
// but plain Node ESM does not: `import '@applicaudia/inkbridge/core'`
// failed with ERR_MODULE_NOT_FOUND because dist/esm/core/index.js imports
// './model' instead of './model.js'. This script walks dist/esm and rewrites
// every relative specifier to its Node-resolvable form:
//   './x' -> './x.js'        (when dist/esm/<dir>/x.js exists)
//   './x' -> './x/index.js'  (when dist/esm/<dir>/x/index.js exists)
// Absolute and bare specifiers (react, perfect-freehand) are left alone;
// specifiers that resolve to nothing are left alone and reported.
// Node-compatible output is verified by the repo's import smoke, not here.
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const esmRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'esm');

function walkJsFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walkJsFiles(full));
    else if (entry.endsWith('.js')) files.push(full);
  }
  return files;
}

/** Node-resolvable specifier for a TS-emitted relative one, or null. */
function resolveSpecifier(specifier, fileDir) {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
  if (/\.(js|mjs|cjs|json)$/.test(specifier)) return null;
  const base = resolve(fileDir, specifier);
  if (existsSync(base + '.js')) return specifier + '.js';
  if (existsSync(join(base, 'index.js'))) return specifier + '/index.js';
  return null;
}

// from '...' | import '...' | import('...') | export * from '...' |
// export { ... } from '...' — relative specifiers only, single quotes
// (tsc emits single-quoted string literals).
const SPECIFIER_PATTERN = /(\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.\.?\/[^'"]+)\2/g;

let rewritten = 0;
const unresolved = [];

for (const file of walkJsFiles(esmRoot)) {
  const source = readFileSync(file, 'utf8');
  const fileDir = dirname(file);
  let touched = false;
  const output = source.replace(SPECIFIER_PATTERN, (match, prefix, quote, specifier) => {
    const resolved = resolveSpecifier(specifier, fileDir);
    if (resolved === null) {
      unresolved.push(`${file}: '${specifier}'`);
      return match;
    }
    if (resolved !== specifier) touched = true;
    rewritten += 1;
    return `${prefix}${quote}${resolved}${quote}`;
  });
  if (touched) writeFileSync(file, output);
}

console.log(`fix-esm-extensions: rewrote ${rewritten} relative specifier(s) under dist/esm`);
if (unresolved.length > 0) {
  console.error('fix-esm-extensions: relative specifiers that resolved to nothing:');
  for (const line of unresolved) console.error(`  ${line}`);
  process.exit(1);
}
