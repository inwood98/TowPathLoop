// Bundles the TypeScript smoke test with esbuild (a Vite dependency) and runs
// it. This avoids relying on Node's extensionless module resolution so the app
// source can keep bundler-style imports.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, globSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [esbuildBin] = globSync('node_modules/@esbuild/*/bin/esbuild', { cwd: root }).map((p) =>
  join(root, p),
);
if (!esbuildBin) {
  console.error('esbuild binary not found under node_modules/@esbuild/*.');
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), 'towpath-'));
const outFile = join(outDir, 'test-route.mjs');

execFileSync(
  esbuildBin,
  [
    'scripts/test-route.ts',
    '--bundle',
    '--platform=node',
    '--format=esm',
    `--outfile=${outFile}`,
    '--log-level=warning',
  ],
  { cwd: root, stdio: 'inherit' },
);

execFileSync(process.execPath, [outFile, ...process.argv.slice(2)], { stdio: 'inherit' });
