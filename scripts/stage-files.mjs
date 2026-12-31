// Copies the server files (server.js, package.json, package-lock.json, server/, public/, gamemodes/) from root
// into out. With extras: false the optional parts (server/extras/ and public/extras/) stay out.
import { cpSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const NO_EXTRAS = ['server/extras', 'public/extras'];

export function copyServerFiles(root, out, { extras = true } = {}) {
  mkdirSync(out, { recursive: true });
  for (const f of ['server.js', 'package.json', 'package-lock.json']) cpSync(join(root, f), join(out, f));
  // Compare the path relative to root, so a folder called extras elsewhere (server/core/extras/) is kept.
  const keep = (src) => {
    if (extras) return true;
    const rel = relative(root, src).split(sep).join('/');
    return !NO_EXTRAS.some((d) => rel === d || rel.startsWith(`${d}/`));
  };
  cpSync(join(root, 'server'), join(out, 'server'), { recursive: true, filter: keep });
  cpSync(join(root, 'public'), join(out, 'public'), { recursive: true, filter: keep });
  cpSync(join(root, 'gamemodes'), join(out, 'gamemodes'), { recursive: true });
}
