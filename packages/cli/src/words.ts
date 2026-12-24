/** What can go wrong while starting a project, in words a person can act on. */
export type Lang = 'en' | 'ar';
export type Trouble = 'no-folder' | 'no-page' | 'not-installed' | 'stopped' | 'slow' | 'no-window';

const WORDS: Record<Lang, Record<Trouble, (detail: string) => string>> = {
  en: {
    'no-folder': () => 'There is no folder at that path.',
    'no-page': () => 'Nothing to open there: no index.html, and no package.json with a "dev" or "start" script. Choose the folder that holds one of them.',
    'not-installed': (d) => `The packages of this project are not installed yet. Run this in its folder first: ${d}`,
    stopped: (d) => `The project stopped before it showed a page.${d}`,
    slow: (d) => `The project did not show a page in time.${d}`,
    'no-window': () => 'This system has no window for choosing a folder. Paste the path instead.',
  },
  ar: {
    'no-folder': () => 'لا يوجد مجلد في هذا المسار.',
    'no-page': () => 'لا يوجد هنا ما يُفتح: لا index.html ولا package.json فيه dev أو start. اختر المجلد الذي يحتوي أحدهما.',
    'not-installed': (d) => `حزم هذا المشروع غير مثبّتة بعد. شغّل هذا الأمر في مجلده أولاً: ${d}`,
    stopped: (d) => `توقّف المشروع قبل أن تظهر صفحته.${d}`,
    slow: (d) => `تأخّر المشروع ولم تظهر صفحته.${d}`,
    'no-window': () => 'لا توجد نافذة لاختيار مجلد على هذا النظام. الصق المسار بدلاً منها.',
  },
};

export class StartError extends Error {
  constructor(readonly code: Trouble, readonly detail = '') { super(WORDS.en[code](detail)); }
}
export const explain = (e: unknown, lang: Lang): string =>
  e instanceof StartError ? WORDS[lang][e.code](e.detail) : e instanceof Error ? e.message : String(e);
