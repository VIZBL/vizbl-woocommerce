// Bundles the storefront runtime into one classic script and enforces the size budget.
// Run with --experimental-strip-types: the file name comes from the app identifier module.
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { RUNTIME_FILE } from '../../app-id/src/index.ts';

const BUDGET = 10 * 1024; // bytes, gzip
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = here(`../dist/${RUNTIME_FILE}`);

mkdirSync(here('../dist'), { recursive: true });
await build({
  entryPoints: [here('../src/index.ts')],
  outfile: out,
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2018',
  legalComments: 'none',
  alias: { '@vizbl/template': here('../../template/src/index.ts'), '@vizbl/app-id': here('../../app-id/src/index.ts') },
});

const raw = readFileSync(out);
const gz = gzipSync(raw, { level: 9 }).length;
console.log(`${RUNTIME_FILE}: ${(raw.length / 1024).toFixed(1)} KB raw, ${(gz / 1024).toFixed(2)} KB gzip (budget ${BUDGET / 1024} KB)`);

if (process.argv.includes('--check-size') && gz > BUDGET) {
  console.error(`size budget exceeded by ${gz - BUDGET} bytes`);
  process.exit(1);
}
