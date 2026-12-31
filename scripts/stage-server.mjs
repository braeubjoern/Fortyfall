// Copies the Fortyfall server (server.js, server/, public/, gamemodes/ and only the dependency files it really
// uses) into <out>. Used by the desktop build (desktop/scripts/stage.mjs) and the Android TV app.
//   node scripts/stage-server.mjs <out dir> [--no-extras]
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { copyServerFiles } from './stage-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const extras = !args.includes('--no-extras');
const positional = args.filter((a) => a !== '--no-extras');
if (!positional[0]) throw new Error('usage: node scripts/stage-server.mjs <out dir> [--no-extras]');
const out = resolve(positional[0]);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyServerFiles(root, out, { extras });

execSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: out, stdio: 'inherit' });
execSync(`node "${join(root, 'scripts', 'prune-deps.mjs')}" "${out}"`, { stdio: 'inherit' });
console.log(`Server staged in ${out}`);
