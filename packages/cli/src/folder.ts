/** The system's own "choose a folder" window. */
import { execFile } from 'node:child_process';
import { StartError } from './words.js';

const ask = (file: string, args: string[]): Promise<string | null> =>
  new Promise((done, fail) => execFile(file, args, { timeout: 600_000, windowsHide: true, encoding: 'utf8' }, (e, out) => {
    if (e && (e as NodeJS.ErrnoException).code === 'ENOENT') fail(new StartError('no-window'));
    else done(out.trim().replace(/[\\/]+$/, '') || null);
  }));

/** Null when it was closed without choosing. Throws when there is no such window here. */
export function chooseFolder(): Promise<string | null> {
  if (process.platform === 'win32') {
    // The owner window is on top, or the dialog would open behind the browser.
    const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$top = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false}
$box = New-Object System.Windows.Forms.FolderBrowserDialog
$box.Description = 'Second Coat: your project folder'
$box.ShowNewFolderButton = $false
if ($box.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) { $box.SelectedPath }`;
    return ask('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]);
  }
  if (process.platform === 'darwin') return ask('osascript', ['-e', 'POSIX path of (choose folder with prompt "Second Coat: your project folder")']);
  return ask('zenity', ['--file-selection', '--directory', '--title=Second Coat: your project folder']);
}
