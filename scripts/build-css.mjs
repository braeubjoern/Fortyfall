// Builds public/css/ from styles/: the icons, Tailwind for each page, and the looks of single tiles (look-css.mjs).
//   node scripts/build-css.mjs            npm run build:css
//   node scripts/build-css.mjs --check    only says whether the files are up to date
//   node scripts/build-css.mjs --watch    npm run watch:css, builds again after each change
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookCss } from './look-css.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const node = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
const PAGES = { display: true, play: true, about: false }; // true: parts of the page can have a look of their own

function build(page) {
  const dir = mkdtempSync(join(tmpdir(), 'fortyfall-css-'));
  try {
    const out = join(dir, 'out.css');
    execFileSync(process.execPath, [join(root, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs'), '-i', `styles/${page}.css`, '-o', out, '--minify'], { cwd: root, stdio: 'pipe' });
    const css = readFileSync(out, 'utf8');
    return PAGES[page] ? lookCss(css) : css;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const file = (page) => join(root, 'public', 'css', `${page}.css`);
function all() {
  node('scripts/icons-css.mjs');
  for (const page of Object.keys(PAGES)) writeFileSync(file(page), build(page));
}

if (process.argv.includes('--check')) {
  node('scripts/icons-css.mjs', '--check');
  const old = Object.keys(PAGES).filter((page) => readFileSync(file(page), 'utf8') !== build(page));
  if (old.length) {
    console.error(`public/css is not up to date (${old.join(', ')}): npm run build:css`);
    process.exitCode = 1;
  }
} else {
  all();
  if (process.argv.includes('--watch')) {
    let timer;
    const changed = (_event, name) => {
      if (!name || /^css[\\/]|icons\.css$/.test(name)) return; // written by the build itself
      clearTimeout(timer);
      timer = setTimeout(() => {
        try { all(); console.log('built'); } catch (e) { console.error(String(e.stderr || e.message)); }
      }, 100);
    };
    for (const dir of ['styles', 'public']) watch(join(root, dir), { recursive: true }, changed);
    console.log('built, waiting for changes');
  }
}
