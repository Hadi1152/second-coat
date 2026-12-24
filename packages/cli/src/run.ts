/** One run of the tool: a site, the project its colors are saved in, and the address to open. */
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { saveReport } from './export.js';
import { listenFrom, planFor, startProject, type Running } from './project.js';
import { createProxy } from './proxy.js';
import { workOf } from './work.js';
import { StartError } from './words.js';
import { belongs, findSites, type Site } from './sites.js';

/** Text of the page script. Filled in by the build. */
declare const __OVERLAY__: string;

export interface Tool {
  address: string;
  project: string;
  stop(): void;
}

export async function openTool(options: {
  target: URL; project: string; port?: number;
  onSave?: (saved: { dir: string; files: string[] }) => void;
}): Promise<Tool> {
  const { target } = options;
  const project = resolve(options.project);
  const server = createProxy({
    target, overlay: typeof __OVERLAY__ === 'string' ? __OVERLAY__ : '', token: randomBytes(24).toString('hex'),
    work: workOf(project),
    save: async (report) => {
      const saved = await saveReport(report, project);
      options.onSave?.(saved);
      return saved;
    },
  });
  const port = await listenFrom(server, options.port ?? 4012);
  return {
    project, address: `http://localhost:${port}${target.pathname}${target.search}`,
    stop: () => { server.closeAllConnections(); server.close(); },
  };
}

/** Running sites, sorted by what we know: from this project, or from nobody knows where. */
export async function sitesFor(project: string): Promise<{ mine: Site[]; unknown: Site[] }> {
  const all = await findSites();
  return { mine: all.filter((s) => belongs(s.folder, project)), unknown: all.filter((s) => s.folder === null) };
}

/** The project's own page: the one that runs already, or a new one. */
export async function siteOf(project: string, say?: (text: string) => void): Promise<{ url: URL; started: Running | null }> {
  const { mine } = await sitesFor(project);
  if (mine[0]) return { url: mine[0].url, started: null };
  const plan = planFor(project);
  if (!plan) throw new StartError('no-page');
  const started = await startProject(plan, say);
  return { url: started.url, started };
}
