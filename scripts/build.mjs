// Builds the plugin from source: the storefront script and the admin screens go into
// plugin/vizbl-button/assets, then the plugin is zipped to dist/vizbl-button.zip.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const root = here('..');
const plugin = here('../plugin/vizbl-button');

execFileSync('pnpm', ['--filter', '@vizbl/runtime', 'run', 'build'], { cwd: root, stdio: 'inherit' });
await mkdir(`${plugin}/assets`, { recursive: true });
await copyFile(here('../packages/runtime/dist/buttonaut.js'), `${plugin}/assets/storefront.js`);

await rm(`${plugin}/assets/admin`, { recursive: true, force: true });
execFileSync('pnpm', ['--dir', 'packages/merchant-admin', 'exec', 'vite', 'build', '--base', './', '--outDir', `${plugin}/assets/admin`, '--emptyOutDir', '--manifest', 'manifest.json'], { cwd: root, stdio: 'inherit' });

await mkdir(here('../dist'), { recursive: true });
await rm(here('../dist/vizbl-button.zip'), { force: true });
execFileSync('zip', ['-rq', here('../dist/vizbl-button.zip'), 'vizbl-button', '-x', '*.DS_Store'], { cwd: here('../plugin'), stdio: 'inherit' });
console.log('dist/vizbl-button.zip');
