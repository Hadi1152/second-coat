<img src="assets/icon.svg" width="88" alt="">

# Second Coat

AI did the first coat. The second one is yours.

Second Coat opens your own website with a small panel on it. Move the colors by hand on the real page until they are the ones you had in mind, then save. No AI picks anything, no account, nothing leaves your computer, and your code is not touched.

[بالعربية](README.ar.md)

| Before | After |
|---|---|
| ![A dashboard in violet and blue](docs/images/before.png) | ![The same dashboard in warm brown, with the panel open](docs/images/after.png) |

## Install

| You want | Use | You need |
|---|---|---|
| The easiest way, on Windows | [Double-click](#1-double-click-windows) | Node.js |
| A button inside your editor | [VS Code or Cursor](#2-vs-code-or-cursor) | Nothing for plain HTML sites |
| A command, on Windows, Mac or Linux | [Terminal](#3-terminal) | Node.js |

All three open the same tool. Node.js means [version 22 or newer](https://nodejs.org). To see which one you have, type `node --version` in a terminal.

### 1. Double-click (Windows)

1. Download [**secondcoat-windows.zip**](https://github.com/Hadi1152/second-coat/releases/latest/download/secondcoat-windows.zip).
2. Right-click it, choose **Extract All**, and open the new folder.
3. Double-click **secondcoat.cmd**. A small black window opens, then this page in your browser:

   ![The start page: a list of projects, each with an Open button](docs/images/start-page.png)

4. Press **Add a project** and choose the folder of your website.
5. Press **Open**. Your site opens with the panel on it.

Keep the black window open while you work. Closing it stops the tool.

### 2. VS Code or Cursor

**On Windows, for VS Code:** do steps 1 and 2 above, then double-click **install-vscode.cmd**. Close VS Code and open it again.

**Everywhere else:**

1. Download [**secondcoat-vscode.vsix**](https://github.com/Hadi1152/second-coat/releases/latest/download/secondcoat-vscode.vsix). Do not double-click it, your computer would open it with another program.
2. In the editor press `Ctrl+Shift+P` (`Cmd+Shift+P` on a Mac), type **Install from VSIX**, press Enter, and choose the file.

**Then, for both:**

1. **File > Open Folder**, and choose the folder of your website.
2. Press **Second Coat** at the bottom right. Your site opens in the browser with the panel on it.

   ![The Second Coat button in the status bar](docs/images/vscode-button.png)

### 3. Terminal

The terminal inside VS Code works too. Install it once:

```bash
npm install -g https://github.com/Hadi1152/second-coat/releases/latest/download/secondcoat.tgz
```

Then, in the folder of any website:

```bash
secondcoat                         # finds the site of this folder, or starts it
secondcoat http://localhost:3000   # or name the address yourself
secondcoat home                    # the page with all your projects
```

`Ctrl+C` stops it.

### If something does not work

| What you see | What to do |
|---|---|
| "Windows protected your PC" | Press **More info**, then **Run anyway**. Windows says this about any new file it does not know. |
| "The dist folder is missing" | The file was opened inside the zip. Extract the whole zip first. |
| "Node.js is missing" or "too old" | Install it from [nodejs.org](https://nodejs.org), then open the file again. |
| No **Second Coat** button in the editor | Open a folder first, the button shows only then. If it still does not, close the editor and open it again. |
| "The packages of this project are not installed yet" | Run the command it names, usually `npm install`, in the folder of your website. |
| It opens the wrong site | Name yours: `secondcoat http://localhost:3000`, or the `secondcoat.address` setting in the editor. |

Anything else: [open an issue](https://github.com/Hadi1152/second-coat/issues) and say which of the three ways you used.

### Update or remove

- **Double-click:** download the new zip. To remove it, delete the folder.
- **Editor:** install the new file over the old one. To remove it, use the Extensions view.
- **Terminal:** run the install command again. To remove it: `npm uninstall -g secondcoat`.

## Use it

- **Ready colors.** Eight palettes worked out from your page and your logo. The Freedom slider decides how far from your own colors they may go.
- **Sliders** for color, strength and background. The track shows the colors you will really get.
- **One thing.** Click a button, a text or a section to color only that, or everything like it. The rest of the page can follow.
- **Hard to read.** Finds every text on the page with too little contrast and shows it fixed. Agree to all, or leave some as they were.
- **Hide it** with `Alt+1`, and bring it back the same way. Unsaved work is kept, also after closing the browser.

Text stays readable whatever you choose, and dark pages keep their depth.

## What you get

**Save** covers the whole site: the other pages it links to are opened out of sight, colored the same way, and saved together. Links that sign out, delete or download are never opened.

Everything goes in a `.secondcoat` folder in your project:

| File | What it is |
|---|---|
| `tokens.css` | The new colors. Load it after your own styles, on every page. |
| `pages/*.css` | Only when a page needs something of its own. The first line names the page. |
| `literals.md` | The file and line of every color written directly in your code. |

The panel also gives you one line to copy for your AI assistant, so it only has to follow a list.

## What it works on

Anything that runs in the browser on your computer: plain HTML, Tailwind, Next.js, Vite, PHP and so on.

Not yet: apps drawn on a canvas, such as Flutter; pictures; style sheets from another site; turning a light site dark.

## Work on it

Needs Node 22+ and pnpm. Ideas are in [IDEAS.md](IDEAS.md), and the reasons behind choices in [docs/DECISIONS.md](docs/DECISIONS.md).

```bash
pnpm install
pnpm build          # the command, the extension and the demo, in dist/
pnpm test           # types and logic
pnpm test:browser   # needs: pnpm exec playwright install chromium
```

| Part | What it does |
|---|---|
| `packages/core` | Color math, palettes that pass their contrast rules, finding the job of each color |
| `packages/overlay` | The panel, and what changes the colors of a real page |
| `packages/cli` | Starts projects, shows your site with the panel on it, writes the files |
| `packages/vscode` | The same tool behind a button in the editor |
| `fixtures/` | Small sites every change is tested on |

## License

MIT
