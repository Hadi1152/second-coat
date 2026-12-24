/** Unsaved work and the list of projects, outside the projects themselves so nothing ends up in their git. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const place = (name: string): string =>
  process.platform === 'win32' ? join(process.env['APPDATA'] ?? homedir(), name) : join(process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), name);

/** By hand: Node's own recursive copy has crashed on some Windows versions. */
function copyFolder(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyFolder(join(from, e.name), join(to, e.name));
    else if (e.isFile()) copyFileSync(join(from, e.name), join(to, e.name));
  }
}

let moved = false;
export const dataFolder = (): string => {
  const own = process.env['SECONDCOAT_HOME'];
  if (own) return own;
  const here = place('secondcoat');
  if (!moved) {
    moved = true;
    // Before 0.3 the tool had another name. Its projects and unsaved work come along, once.
    const old = place('1or2');
    try { if (!existsSync(here) && existsSync(old)) copyFolder(old, here); } catch { /* starts empty then */ }
  }
  return here;
};

const MAX = 500_000;

/** Where the page left off in this project. Losing it is a pity, never an error. */
export function workOf(project: string): { read(): Promise<unknown>; write(work: unknown): Promise<void> } {
  const dir = resolve(project);
  const name = createHash('sha256').update(process.platform === 'win32' ? dir.toLowerCase() : dir).digest('hex').slice(0, 20);
  const file = join(dataFolder(), 'work', `${name}.json`);
  let last: Promise<void> = Promise.resolve();
  return {
    async read() {
      try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
    },
    write(work) {
      const text = JSON.stringify(work);
      if (typeof work !== 'object' || work === null || text.length > MAX) return Promise.resolve();
      last = last.then(async () => {
        await mkdir(join(file, '..'), { recursive: true });
        await writeFile(file + '.new', text, 'utf8');
        await rename(file + '.new', file); // whole or not at all
      }).catch(() => {});
      return last;
    },
  };
}
