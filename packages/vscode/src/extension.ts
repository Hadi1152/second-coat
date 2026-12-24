/** The tool inside VS Code, Cursor and other editors of the family: one button in the status bar. */
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import * as vscode from 'vscode';
import { planFor, startProject, type Running } from '../../cli/src/project.js';
import { openTool, sitesFor, type Tool } from '../../cli/src/run.js';
import { isLocal, listening } from '../../cli/src/sites.js';
import { explain, StartError, type Lang } from '../../cli/src/words.js';

const en = {
  tip: 'Choose the colors of your site', running: 'The color bar is on your site',
  noFolder: 'Open the folder of your project first.', whichFolder: 'Which project?',
  starting: 'Opening your site...',
  whichSite: 'Which page is your site?', start: 'Start this project', files: 'Show the files of this folder',
  again: 'Open the page again', stop: 'Stop', colors: 'Show the saved colors',
  saved: (f: string) => `Colors saved in ${f}`, show: 'Show', log: 'Show details', stopped: 'Your project stopped, so Second Coat stopped too.',
  dead: (a: string) => `Nothing answers at ${a}. Start your site, or empty the "secondcoat.address" setting.`,
};
const ar: typeof en = {
  tip: 'اختر ألوان موقعك', running: 'شريط الألوان مفتوح على موقعك',
  noFolder: 'افتح مجلد مشروعك أولاً.', whichFolder: 'أي مشروع؟',
  starting: 'يُفتح موقعك...',
  whichSite: 'أي صفحة هي موقعك؟', start: 'شغّل هذا المشروع', files: 'اعرض ملفات هذا المجلد',
  again: 'افتح الصفحة مرة ثانية', stop: 'أوقف الأداة', colors: 'اعرض الألوان المحفوظة',
  saved: (f) => `حُفظت الألوان في ${f}`, show: 'اعرضها', log: 'التفاصيل', stopped: 'توقّف مشروعك، فتوقّفت الأداة معه.',
  dead: (a) => `لا شيء يعمل على ${a}. شغّل موقعك، أو أفرغ الإعداد "secondcoat.address".`,
};

interface Open { tool: Tool; started: Running | null }

export function activate(context: vscode.ExtensionContext): void {
  const lang = (): Lang => {
    const set = vscode.workspace.getConfiguration('secondcoat').get<string>('language');
    if (set === 'ar' || set === 'en') return set;
    return /^ar/i.test(vscode.env.language) || /^ar/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ar' : 'en';
  };
  const words = (): typeof en => (lang() === 'ar' ? ar : en);
  const log = vscode.window.createOutputChannel('Second Coat');
  const bar = vscode.window.createStatusBarItem('secondcoat.open', vscode.StatusBarAlignment.Right, 90);
  bar.name = 'Second Coat';
  bar.command = 'secondcoat.open';
  let open: Open | null = null;
  let busy = false;

  const draw = (): void => {
    bar.text = busy ? '$(sync~spin) Second Coat' : open ? '$(eye) Second Coat' : '$(paintcan) Second Coat';
    bar.tooltip = open ? words().running : words().tip;
    void vscode.commands.executeCommand('setContext', 'secondcoat.running', open !== null);
    if (vscode.workspace.workspaceFolders?.length) bar.show();
    else bar.hide();
  };
  const stop = (): void => {
    const was = open;
    open = null;
    was?.tool.stop();
    was?.started?.stop();
    draw();
  };

  /** The folder that was right-clicked, the only one open, or a question. */
  const project = async (clicked?: vscode.Uri): Promise<string | null> => {
    if (clicked?.scheme === 'file') return statSync(clicked.fsPath).isDirectory() ? clicked.fsPath : dirname(clicked.fsPath);
    const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file');
    if (folders.length === 0) { void vscode.window.showInformationMessage(words().noFolder); return null; }
    if (folders.length === 1) return folders[0]!.uri.fsPath;
    return (await vscode.window.showWorkspaceFolderPick({ placeHolder: words().whichFolder }))?.uri.fsPath ?? null;
  };

  /** A page that runs already when it is this project's, otherwise the project is started. Null: the person backed out. */
  const page = async (dir: string): Promise<{ url: URL; started: Running | null } | null> => {
    const t = words();
    const set = vscode.workspace.getConfiguration('secondcoat', vscode.Uri.file(dir)).get<string>('address')?.trim();
    if (set) {
      const text = /^https?:/i.test(set) ? set : `http://${set}`;
      const url = URL.canParse(text) ? new URL(text) : null;
      if (!url || !isLocal(url.hostname) || !(await listening(url))) throw new Error(t.dead(set));
      return { url, started: null };
    }
    const { mine, unknown } = await sitesFor(dir);
    if (mine[0]) return { url: mine[0].url, started: null };
    const plan = planFor(dir);
    if (unknown.length) {
      // Something runs, and we cannot tell whose it is. Saving colors in the wrong project would be worse than asking.
      const own = plan ? [{ label: plan.kind === 'script' ? t.start : t.files, description: plan.kind === 'script' ? plan.command : basename(plan.root), url: null as URL | null }] : [];
      const picked = await vscode.window.showQuickPick(
        [...own, ...unknown.map((s) => ({ label: s.title || s.url.host, description: s.url.origin, url: s.url as URL | null }))], { placeHolder: t.whichSite },
      );
      if (!picked) return null;
      if (picked.url) return { url: picked.url, started: null };
    }
    if (!plan) throw new StartError('no-page');
    if (plan.kind === 'script') log.appendLine(`> ${plan.command}`);
    // eslint-disable-next-line no-control-regex
    const started = await startProject(plan, (s) => log.append(s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')));
    return { url: started.url, started };
  };

  const show = (address: string): Thenable<boolean> => vscode.env.openExternal(vscode.Uri.parse(address, true));
  const showColors = async (dir: string): Promise<void> => {
    await vscode.window.showTextDocument(vscode.Uri.file(join(dir, '.secondcoat', 'tokens.css')), { preview: false });
  };

  const menu = async (it: Open): Promise<void> => {
    const t = words();
    const items: { label: string; act: () => void }[] = [{ label: `$(link-external) ${t.again}`, act: () => void show(it.tool.address) }];
    if (existsSync(join(it.tool.project, '.secondcoat', 'tokens.css'))) items.push({ label: `$(symbol-color) ${t.colors}`, act: () => void showColors(it.tool.project) });
    items.push({ label: `$(debug-stop) ${t.stop}`, act: stop });
    (await vscode.window.showQuickPick(items, { placeHolder: t.running }))?.act();
  };

  const run = async (clicked?: vscode.Uri): Promise<void> => {
    if (busy) return;
    const dir = clicked || !open ? await project(clicked) : open.tool.project;
    if (!dir) return;
    if (open?.tool.project === dir) return menu(open);
    if (open) stop();
    busy = true;
    draw();
    let started: Running | null = null;
    try {
      const at = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: words().starting }, () => page(dir));
      if (!at) return;
      started = at.started;
      const tool = await openTool({
        target: at.url, project: dir,
        onSave: ({ files }) => {
          const t = words();
          void vscode.window.showInformationMessage(t.saved(files[0]!), t.show).then((x) => { if (x) void showColors(dir); });
        },
      });
      const mine: Open = { tool, started };
      open = mine;
      started?.onExit(() => { if (open === mine) { stop(); void vscode.window.showWarningMessage(words().stopped); } });
      void show(tool.address);
    } catch (e) {
      started?.stop();
      const why = explain(e, lang());
      log.appendLine(why);
      void vscode.window.showErrorMessage(why.split('\n')[0]!, words().log).then((x) => { if (x) log.show(); });
    } finally {
      busy = false;
      draw();
    }
  };

  context.subscriptions.push(
    bar, log, { dispose: stop },
    vscode.commands.registerCommand('secondcoat.open', (clicked?: vscode.Uri) => run(clicked instanceof vscode.Uri ? clicked : undefined)),
    vscode.commands.registerCommand('secondcoat.stop', stop),
    vscode.workspace.onDidChangeWorkspaceFolders(draw),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('secondcoat')) draw(); }),
  );
  draw();
}
