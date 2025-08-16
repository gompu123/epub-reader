import { openEpubFromFile, prepareChapterHtml, joinPath } from './epub.js';
import { t, setLanguage, getLanguage } from './i18n.js';
import { translateDocument } from './translate.js';

// UI elements
const fileInput = document.getElementById('fileInput');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const positionEl = document.getElementById('position');
const iframe = document.getElementById('page');
const tocPanel = document.getElementById('tocPanel');
const tocToggle = document.getElementById('tocToggle');
const decFont = document.getElementById('decreaseFont');
const incFont = document.getElementById('increaseFont');
const decLine = document.getElementById('decreaseLine');
const incLine = document.getElementById('increaseLine');
const decMargin = document.getElementById('decreaseMargin');
const incMargin = document.getElementById('increaseMargin');
const themeSelect = document.getElementById('themeSelect');
const fontSelect = document.getElementById('fontSelect');
const fontFile = document.getElementById('fontFile');
const paginationToggle = document.getElementById('paginationToggle');
const appTitle = document.getElementById('appTitle');
const openLabel = document.getElementById('openLabel');
const themeLabel = document.getElementById('themeLabel');
const fontLabel = document.getElementById('fontLabel');
const addFontLabel = document.getElementById('addFontLabel');
const footerSupport = document.getElementById('footerSupport');
const langSelect = document.getElementById('langSelect');
const contentLangSelect = document.getElementById('contentLangSelect');
const translateToggle = document.getElementById('translateToggle');
const translateToggleLabel = document.getElementById('translateToggleLabel');
const glossaryLabel = document.getElementById('glossaryLabel');
const glossaryFile = document.getElementById('glossaryFile');
const providerSelect = document.getElementById('providerSelect');
const openaiKeyInput = document.getElementById('openaiKey');
const openaiBaseInput = document.getElementById('openaiBase');
const geminiKeyInput = document.getElementById('geminiKey');

// Reader state and preferences
let state = {
  book: null,
  chapterIndex: 0,
  fontScale: 100, // percent
  lineHeight: 170, // percent
  pageMargin: 24, // px
  theme: 'dark',
  fontFamily: 'publisher',
  paginated: true,
  pageIndex: 0, // current page in chapter for paginated mode
  _pageCount: 0,
  _pendingFragment: null,
  bookId: null,
  customFonts: {}, // id -> { id, name, dataUrl, cssFamily }
  // Translation
  translateEnabled: false,
  contentLang: 'auto',
  glossary: null,
  provider: 'glossary',
  openaiKey: '',
  openaiBase: 'https://api.openai.com',
  openaiModel: 'gpt-5-mini',
  geminiKey: '',
  geminiModel: 'gemini-2.5-flash-lite',
};

fileInput.addEventListener('change', async (e) => {
  const file = /** @type {HTMLInputElement} */(e.target).files?.[0];
  if (!file) return;
  resetState();
  try {
    setBusy(true);
    state.book = await openEpubFromFile(file);
    state.bookId = computeBookId(file);
    restorePreferences();
    if (langSelect) langSelect.value = getLanguage();
    applyUiTranslations();
    restoreCustomFonts();
    buildToc(state.book);
    const saved = loadPosition();
    if (saved) {
      state.chapterIndex = saved.chapterIndex || 0;
      state.pageIndex = saved.pageIndex || 0;
      state.paginated = saved.paginated ?? state.paginated;
    } else {
      state.chapterIndex = 0;
      state.pageIndex = 0;
    }
    await renderChapter();
    updateNav();
  } catch (err) {
    alert(t('error.openFailed') + ': ' + (err?.message || err));
    console.error(err);
  } finally {
    setBusy(false);
  }
});

prevBtn.addEventListener('click', async () => {
  if (!state.book) return;
  if (state.paginated) {
    if (await prevPage()) return;
  }
  if (state.chapterIndex > 0) {
    state.chapterIndex--;
    state.pageIndex = Number.MAX_SAFE_INTEGER; // jump to end of chapter
    await renderChapter();
    updateNav();
  }
});

nextBtn.addEventListener('click', async () => {
  if (!state.book) return;
  if (state.paginated) {
    if (await nextPage()) return;
  }
  if (state.chapterIndex < state.book.spineLength - 1) {
    state.chapterIndex++;
    state.pageIndex = 0;
    await renderChapter();
    updateNav();
  }
});

tocToggle.addEventListener('click', () => {
  const hidden = tocPanel.hasAttribute('hidden');
  if (hidden) tocPanel.removeAttribute('hidden'); else tocPanel.setAttribute('hidden', '');
  tocToggle.setAttribute('aria-expanded', hidden ? 'true' : 'false');
});

incFont.addEventListener('click', () => changeFontScale(10));
decFont.addEventListener('click', () => changeFontScale(-10));
incLine.addEventListener('click', () => changeLineHeight(10));
decLine.addEventListener('click', () => changeLineHeight(-10));
incMargin.addEventListener('click', () => changeMargin(8));
decMargin.addEventListener('click', () => changeMargin(-8));
themeSelect?.addEventListener('change', (e) => setTheme(e.target.value));
fontSelect?.addEventListener('change', (e) => setFontFamily(e.target.value));
fontFile?.addEventListener('change', async (e) => {
  const file = /** @type {HTMLInputElement} */(e.target).files?.[0];
  if (!file) return;
  await addCustomFont(file);
  // reset input so same file can be added again if needed
  e.target.value = '';
});
paginationToggle?.addEventListener('click', () => togglePagination());
langSelect?.addEventListener('change', (e) => changeLanguage(e.target.value));
contentLangSelect?.addEventListener('change', async (e) => { setContentLang(e.target.value); if (state.translateEnabled) await rerenderForTranslation(); });
translateToggle?.addEventListener('change', async (e) => { await toggleTranslate(e.target.checked); });
glossaryFile?.addEventListener('change', async (e) => {
  const file = /** @type {HTMLInputElement} */(e.target).files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const json = JSON.parse(text);
    state.glossary = json;
    savePreferences();
    if (state.translateEnabled) await translateCurrentDoc();
  } catch (err) {
    alert('Invalid glossary JSON: ' + (err?.message || err));
  } finally {
    e.target.value = '';
  }
});
providerSelect?.addEventListener('change', async (e) => { state.provider = e.target.value; savePreferences(); applyUiTranslations(); if (state.translateEnabled) await rerenderForTranslation(); });
openaiKeyInput?.addEventListener('input', (e) => { state.openaiKey = e.target.value; savePreferences(); });
openaiBaseInput?.addEventListener('input', (e) => { state.openaiBase = e.target.value; savePreferences(); });
geminiKeyInput?.addEventListener('input', (e) => { state.geminiKey = e.target.value; savePreferences(); });

// Initial i18n setup on page load
const _prefs = loadPrefs() || {};
if (langSelect) langSelect.value = getLanguage();
if (contentLangSelect) contentLangSelect.value = _prefs.contentLang || 'auto';
if (translateToggle) translateToggle.checked = _prefs.translateEnabled || false;
if (providerSelect) providerSelect.value = _prefs.provider || 'glossary';
if (openaiKeyInput) openaiKeyInput.value = _prefs.openaiKey || '';
if (openaiBaseInput) openaiBaseInput.value = _prefs.openaiBase || 'https://api.openai.com';
if (geminiKeyInput) geminiKeyInput.value = _prefs.geminiKey || '';
applyUiTranslations();

function changeFontScale(delta) {
  state.fontScale = Math.min(200, Math.max(70, state.fontScale + delta));
  // Apply to current iframe
  const doc = iframe.contentDocument;
  if (doc) {
    doc.documentElement.style.setProperty('--reader-font', state.fontScale + '%');
    recalcPagination();
  }
  savePreferences();
}

function changeLineHeight(delta) {
  state.lineHeight = Math.min(240, Math.max(120, state.lineHeight + delta));
  const doc = iframe.contentDocument;
  if (doc) {
    doc.documentElement.style.setProperty('--reader-line-height', (state.lineHeight / 100).toString());
    recalcPagination();
  }
  savePreferences();
}

function changeMargin(delta) {
  state.pageMargin = Math.min(80, Math.max(8, state.pageMargin + delta));
  const doc = iframe.contentDocument;
  if (doc) {
    doc.documentElement.style.setProperty('--reader-page-margin', state.pageMargin + 'px');
    recalcPagination();
  }
  savePreferences();
}

function setTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  const colors = themeColors(theme);
  const doc = iframe.contentDocument;
  if (doc) applyThemeToDoc(doc, colors);
  savePreferences();
}

function togglePagination() {
  state.paginated = !state.paginated;
  if (paginationToggle) paginationToggle.textContent = state.paginated ? t('btn.pagination.page') : t('btn.pagination.scroll');
  renderChapter();
  savePreferences();
}

function setContentLang(lang) {
  state.contentLang = lang;
  savePreferences();
}

async function toggleTranslate(on) {
  state.translateEnabled = !!on;
  savePreferences();
  // Always rerender to ensure translation operates on original text
  await rerenderForTranslation();
}

function resetState() {
  state = { book: null, chapterIndex: 0, fontScale: 100, lineHeight: 170, pageMargin: 24, theme: 'dark', paginated: true, pageIndex: 0, _pageCount: 0, _pendingFragment: null, bookId: null };
  state.fontFamily = 'publisher';
  state.customFonts = {};
  state.translateEnabled = false;
  state.contentLang = 'auto';
  state.glossary = null;
  iframe.srcdoc = '';
  positionEl.textContent = '—';
  tocPanel.innerHTML = '';
  prevBtn.disabled = true;
  nextBtn.disabled = true;
}

function setBusy(on) {
  document.body.style.cursor = on ? 'progress' : '';
}

function updateNav() {
  if (!state.book) return;
  prevBtn.disabled = state.chapterIndex <= 0;
  nextBtn.disabled = state.chapterIndex >= state.book.spineLength - 1;
  const pagePart = state._pageCount && state.paginated ? t('position.page', { n: Math.min(state.pageIndex + 1, state._pageCount), total: state._pageCount }) + ' • ' : '';
  positionEl.textContent = `${pagePart}${t('position.chapter', { n: state.chapterIndex + 1, total: state.book.spineLength })}`;
}

async function renderChapter(targetHref) {
  const book = state.book;
  if (!book) return;
  // Determine chapter path: either explicit href or from spine idref
  let chapterPath;
  if (targetHref) {
    // Might include a fragment
    const [path, frag] = targetHref.split('#');
    chapterPath = path;
    state._pendingFragment = frag || null;
  } else {
    const { idref } = book.spine[state.chapterIndex];
    const item = book.itemById(idref);
    if (!item) throw new Error('Spine references missing item: ' + idref);
    chapterPath = book.resolvePath(item.href);
  }
  const htmlRaw = await book.zip.text(chapterPath);
  const htmlPrepared = await prepareChapterHtml({ book, chapterPath, htmlText: htmlRaw });
  // Render into iframe via srcdoc
  iframe.srcdoc = htmlPrepared;
  iframe.onload = () => {
    const doc = iframe.contentDocument;
    if (!doc) return;
    // Apply reading prefs
    doc.documentElement.style.setProperty('--reader-font', state.fontScale + '%');
    doc.documentElement.style.setProperty('--reader-line-height', (state.lineHeight / 100).toString());
    doc.documentElement.style.setProperty('--reader-page-margin', state.pageMargin + 'px');
    doc.documentElement.style.setProperty('--viewport-w', iframe.clientWidth + 'px');
    applyThemeToDoc(doc, themeColors(state.theme));
    installCustomFontsInDoc(doc);
    applyFontFamilyToDoc(doc, state.fontFamily);
    // Setup pagination wrapper and mode
    ensureWrapper(doc);
    setPaginated(doc, state.paginated);
    recalcPagination();
    // Intercept internal links to navigate within the EPUB
    wireInternalLinks(chapterPath);
    // Scroll to fragment if any
    if (state._pendingFragment) {
      const target = doc.getElementById(state._pendingFragment);
      if (target) {
        if (state.paginated) { goToElementPaginated(doc, target); }
        else { target.scrollIntoView({ block: 'start' }); }
      }
      state._pendingFragment = null;
    }
    // Honor end/start positions across chapters
    if (state.paginated) {
      const pages = computePageCount();
      if (state.pageIndex === Number.MAX_SAFE_INTEGER) state.pageIndex = Math.max(0, pages - 1);
      scrollToPage(state.pageIndex);
      savePosition();
    } else {
      savePosition();
    }
    updateNav();
    // Apply content translation after initial layout
    if (state.translateEnabled) translateCurrentDoc();
  };
}

function wireInternalLinks(currentPath) {
  const doc = iframe.contentDocument;
  if (!doc) return;
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') || '';
    if (href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('data:')) continue;
    a.addEventListener('click', async (e) => {
      e.preventDefault();
      // Resolve relative to current chapter
      const abs = joinPath(currentPath.split('/').slice(0, -1).join('/'), href);
      const [path] = abs.split('#');
      // If within same chapter, just scroll
      if (path === currentPath) {
        const frag = abs.split('#')[1];
        if (frag) {
          const el = doc.getElementById(frag);
          if (!el) return;
          if (state.paginated) goToElementPaginated(doc, el); else el.scrollIntoView({ block: 'start' });
          savePosition();
          updateNav();
        }
        return;
      }
      // Find the spine index for that path
      const targetIdx = findSpineIndexByPath(abs);
      if (targetIdx >= 0) {
        state.chapterIndex = targetIdx;
        await renderChapter(abs);
        updateNav();
      }
    });
  }
}

function findSpineIndexByPath(absPath) {
  const { book } = state;
  if (!book) return -1;
  const [path] = absPath.split('#');
  for (let i = 0; i < book.spine.length; i++) {
    const item = book.itemById(book.spine[i].idref);
    if (!item) continue;
    const full = book.resolvePath(item.href);
    if (full === path) return i;
  }
  return -1;
}

function buildToc(book) {
  tocPanel.innerHTML = '';
  const title = document.createElement('div');
  title.textContent = book.metadata.title || 'Table of contents';
  title.style.fontWeight = '600';
  title.style.margin = '6px 0 10px 0';
  tocPanel.appendChild(title);
  const list = buildTocList(book.toc);
  tocPanel.appendChild(list);
}

function buildTocList(items) {
  const ul = document.createElement('ul');
  for (const item of items) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = item.label || item.href;
    a.addEventListener('click', async (e) => {
      e.preventDefault();
      await goToHref(item.href);
      if (!matchMedia('(min-width: 900px)').matches) {
        tocPanel.setAttribute('hidden', '');
        tocToggle.setAttribute('aria-expanded', 'false');
      }
    });
    li.appendChild(a);
    if (item.children?.length) li.appendChild(buildTocList(item.children));
    ul.appendChild(li);
  }
  return ul;
}

async function goToHref(href) {
  const [path] = href.split('#');
  const idx = findSpineIndexByPath(path);
  if (idx >= 0) {
    state.chapterIndex = idx;
    await renderChapter(href);
    updateNav();
  }
}

// Font family control
function setFontFamily(key) {
  state.fontFamily = key;
  const doc = iframe.contentDocument;
  if (doc) applyFontFamilyToDoc(doc, key);
  if (fontSelect) fontSelect.value = key;
  savePreferences();
}

function applyFontFamilyToDoc(doc, key) {
  if (isCustomKey(key)) {
    const f = getCustomFontByKey(key);
    if (f) {
      installOneCustomFont(doc, f);
      doc.documentElement.style.setProperty('--reader-font-family', `'${f.cssFamily}', ${fontStacks('serif')}`);
    }
    recalcPagination();
    return;
  }
  const stack = fontStacks(key);
  if (key === 'publisher') {
    doc.documentElement.style.setProperty('--reader-font-family', 'inherit');
  } else {
    doc.documentElement.style.setProperty('--reader-font-family', stack);
  }
  recalcPagination();
}

function fontStacks(key) {
  switch (key) {
    case 'serif':
      return 'Iowan Old Style, Palatino, "Times New Roman", Times, Georgia, serif';
    case 'sans':
      return 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif';
    case 'mono':
      return 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
    case 'dyslexic':
      return 'OpenDyslexic, Atkinson Hyperlegible, Comic Sans MS, "Comic Sans", Arial, sans-serif';
    default:
      return 'inherit';
  }
}

// Pagination helpers
function ensureWrapper(doc) {
  if (doc.getElementById('_epubWrap')) return;
  const wrap = doc.createElement('div');
  wrap.id = '_epubWrap';
  const nodes = Array.from(doc.body.childNodes);
  for (const n of nodes) wrap.appendChild(n);
  doc.body.appendChild(wrap);
}

function setPaginated(doc, on) {
  if (on) doc.documentElement.classList.add('paginated'); else doc.documentElement.classList.remove('paginated');
}

function recalcPagination() {
  const doc = iframe.contentDocument;
  if (!doc) return;
  doc.documentElement.style.setProperty('--viewport-w', iframe.clientWidth + 'px');
  state._pageCount = computePageCount();
  if (state.paginated) scrollToPage(state.pageIndex);
  updateNav();
}

async function translateCurrentDoc() {
  const doc = iframe.contentDocument;
  if (!doc) return;
  try {
    const provider = state.provider || 'glossary';
    const targetLang = state.contentLang && state.contentLang !== 'auto' ? state.contentLang : getLanguage();
    const options = { provider, targetLang, glossary: state.glossary, aiGranularity: 'paragraphs' };
    if (provider === 'openai') options.openai = { apiKey: state.openaiKey, baseUrl: state.openaiBase, model: state.openaiModel };
    if (provider === 'gemini') options.gemini = { apiKey: state.geminiKey, model: state.geminiModel };
    await translateDocument(doc, options);
  } catch (e) {
    console.warn('Translate failed:', e);
  }
}

async function rerenderForTranslation() {
  // Re-render current chapter; renderChapter will apply translation if enabled
  await renderChapter();
}

function computePageCount() {
  const doc = iframe.contentDocument;
  if (!doc || !state.paginated) return 0;
  const scrollEl = doc.documentElement;
  const viewport = iframe.clientWidth;
  const total = scrollEl.scrollWidth;
  const pages = Math.max(1, Math.ceil(total / Math.max(1, viewport)));
  return pages;
}

function scrollToPage(pageIndex) {
  const doc = iframe.contentDocument;
  if (!doc || !state.paginated) return;
  const viewport = iframe.clientWidth;
  const scrollEl = doc.documentElement;
  const target = Math.max(0, Math.min(pageIndex, Math.max(0, computePageCount() - 1))) * viewport;
  scrollEl.scrollLeft = target;
  state.pageIndex = Math.floor(scrollEl.scrollLeft / Math.max(1, viewport));
}

async function nextPage() {
  const pages = computePageCount();
  if (!pages) return false;
  if (state.pageIndex < pages - 1) {
    scrollToPage(state.pageIndex + 1);
    savePosition();
    updateNav();
    return true;
  }
  return false;
}

async function prevPage() {
  const pages = computePageCount();
  if (!pages) return false;
  if (state.pageIndex > 0) {
    scrollToPage(state.pageIndex - 1);
    savePosition();
    updateNav();
    return true;
  }
  return false;
}

function goToElementPaginated(doc, el) {
  const scrollEl = doc.documentElement;
  const rect = el.getBoundingClientRect();
  const currentLeft = scrollEl.scrollLeft;
  const absLeft = rect.left + currentLeft;
  const viewport = iframe.clientWidth;
  const page = Math.floor(absLeft / Math.max(1, viewport));
  scrollToPage(page);
}

// Theme helpers
function applyThemeToDoc(doc, colors) {
  doc.documentElement.style.setProperty('--reader-bg', colors.bg);
  doc.documentElement.style.setProperty('--reader-fg', colors.fg);
  doc.documentElement.style.setProperty('--reader-link', colors.link);
}

function themeColors(theme) {
  switch (theme) {
    case 'sepia':
      return { bg: '#f4ecd8', fg: '#3a2f2a', link: '#6c4f2e' };
    case 'light':
      return { bg: '#ffffff', fg: '#0b0f14', link: '#1e63d6' };
    default:
      return { bg: '#0b0e12', fg: '#e6edf3', link: '#8cb4ff' };
  }
}

// Persistence
function computeBookId(file) {
  return `${file.name}|${file.size}|${file.lastModified || 0}`;
}

function positionKey() { return state.bookId ? `epubReader:position:${state.bookId}` : null; }
function prefsKey() { return 'epubReader:prefs'; }

function savePosition() {
  const key = positionKey(); if (!key) return;
  const data = { chapterIndex: state.chapterIndex, pageIndex: state.paginated ? state.pageIndex : 0, paginated: state.paginated };
  try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
}

function loadPosition() {
  const key = positionKey(); if (!key) return null;
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function savePreferences() {
  const prefs = { theme: state.theme, fontScale: state.fontScale, lineHeight: state.lineHeight, pageMargin: state.pageMargin, paginated: state.paginated, fontFamily: state.fontFamily, translateEnabled: state.translateEnabled, contentLang: state.contentLang };
  try { localStorage.setItem(prefsKey(), JSON.stringify(prefs)); } catch {}
}

function restorePreferences() {
  try {
    const raw = localStorage.getItem(prefsKey());
    if (!raw) return;
    const p = JSON.parse(raw);
    state.theme = p.theme || state.theme; document.documentElement.setAttribute('data-theme', state.theme); if (themeSelect) themeSelect.value = state.theme;
    state.fontScale = p.fontScale ?? state.fontScale;
    state.lineHeight = p.lineHeight ?? state.lineHeight;
    state.pageMargin = p.pageMargin ?? state.pageMargin;
    state.paginated = p.paginated ?? state.paginated; if (paginationToggle) paginationToggle.textContent = state.paginated ? 'Page' : 'Scroll';
    state.fontFamily = p.fontFamily || state.fontFamily; if (fontSelect) fontSelect.value = state.fontFamily;
    state.translateEnabled = p.translateEnabled ?? state.translateEnabled; if (translateToggle) translateToggle.checked = state.translateEnabled;
    state.contentLang = p.contentLang || state.contentLang; if (contentLangSelect) contentLangSelect.value = state.contentLang;
  } catch {}
}

function loadPrefs() {
  try { const raw = localStorage.getItem(prefsKey()); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

// Re-paginate on host resize
window.addEventListener('resize', () => recalcPagination());

// Custom font support
async function addCustomFont(file) {
  try {
    const name = (file.name || 'CustomFont').replace(/\.[^.]+$/, '');
    const id = `${name}-${file.size}-${file.lastModified || Date.now()}`;
    const dataUrl = await fileToDataUrl(file);
    const cssFamily = `UserFont_${hashString(id)}`;
    const font = { id, name, dataUrl, cssFamily };
    state.customFonts[id] = font;
    persistCustomFonts();
    refreshFontSelect();
    // Optionally select the new font immediately
    setFontFamily(`custom:${id}`);
  } catch (e) {
    alert('Failed to add font: ' + (e?.message || e));
    console.error(e);
  }
}

function refreshFontSelect() {
  if (!fontSelect) return;
  // Remove current Custom group
  Array.from(fontSelect.querySelectorAll('optgroup[label="Custom"]')).forEach(g => g.remove());
  const group = document.createElement('optgroup');
  group.label = 'Custom';
  const fonts = Object.values(state.customFonts);
  for (const f of fonts) {
    const opt = document.createElement('option');
    opt.value = `custom:${f.id}`;
    opt.textContent = f.name;
    group.appendChild(opt);
  }
  if (fonts.length) fontSelect.appendChild(group);
}

function installCustomFontsInDoc(doc) {
  for (const f of Object.values(state.customFonts)) installOneCustomFont(doc, f);
}

function installOneCustomFont(doc, font) {
  const styleId = `font-${font.id}`;
  if (doc.getElementById(styleId)) return;
  const style = doc.createElement('style');
  style.id = styleId;
  style.textContent = `@font-face { font-family: '${font.cssFamily}'; src: url(${JSON.stringify(font.dataUrl)}); font-display: swap; }`;
  doc.head?.appendChild(style);
}

function isCustomKey(key) { return typeof key === 'string' && key.startsWith('custom:'); }

function getCustomFontByKey(key) {
  if (!isCustomKey(key)) return null;
  const id = key.slice('custom:'.length);
  return state.customFonts[id] || null;
}

function persistCustomFonts() {
  try { localStorage.setItem('epubReader:customFonts', JSON.stringify(state.customFonts)); } catch {}
}

function restoreCustomFonts() {
  try {
    const raw = localStorage.getItem('epubReader:customFonts');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') state.customFonts = parsed;
    refreshFontSelect();
    if (fontSelect && state.fontFamily) fontSelect.value = state.fontFamily;
  } catch {}
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error || new Error('Failed to read file'));
    fr.readAsDataURL(file);
  });
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

// Language / i18n
function applyUiTranslations() {
  if (appTitle) appTitle.textContent = t('app.title');
  if (openLabel) openLabel.textContent = t('btn.open');
  if (tocToggle) tocToggle.textContent = t('btn.toc');
  if (paginationToggle) paginationToggle.textContent = state.paginated ? t('btn.pagination.page') : t('btn.pagination.scroll');
  if (themeLabel) themeLabel.textContent = t('label.theme');
  if (fontLabel) fontLabel.textContent = t('label.font');
  if (addFontLabel) addFontLabel.textContent = t('label.addFont');
  if (translateToggleLabel) translateToggleLabel.textContent = t('label.translateEnable');
  const cl = document.getElementById('contentLangLabel');
  if (cl) cl.textContent = t('label.contentLang');
  if (glossaryLabel) glossaryLabel.textContent = t('label.glossary');
  const providerLabel = document.getElementById('providerLabel');
  if (providerLabel) providerLabel.textContent = t('label.provider');
  if (providerSelect) {
    for (const opt of providerSelect.options) {
      if (opt.value === 'glossary') opt.textContent = t('provider.glossary');
      if (opt.value === 'openai') opt.textContent = t('provider.openai');
      if (opt.value === 'gemini') opt.textContent = t('provider.gemini');
    }
  }
  const oaiKeyLabel = document.getElementById('openaiKeyLabel'); if (oaiKeyLabel) oaiKeyLabel.textContent = t('label.openaiKey');
  const oaiBaseLabel = document.getElementById('openaiBaseLabel'); if (oaiBaseLabel) oaiBaseLabel.textContent = t('label.openaiBase');
  const gemKeyLabel = document.getElementById('geminiKeyLabel'); if (gemKeyLabel) gemKeyLabel.textContent = t('label.geminiKey');
  if (footerSupport) footerSupport.textContent = t('footer.support');
  // Theme options
  if (themeSelect) {
    for (const opt of themeSelect.options) {
      if (opt.value === 'dark') opt.textContent = t('theme.dark');
      if (opt.value === 'sepia') opt.textContent = t('theme.sepia');
      if (opt.value === 'light') opt.textContent = t('theme.light');
    }
  }
  // Font options (built-in only; custom keep names)
  if (fontSelect) {
    for (const opt of fontSelect.querySelectorAll('option')) {
      if (opt.value === 'publisher') opt.textContent = t('font.publisher');
      if (opt.value === 'serif') opt.textContent = t('font.serif');
      if (opt.value === 'sans') opt.textContent = t('font.sans');
      if (opt.value === 'dyslexic') opt.textContent = t('font.dyslexic');
      if (opt.value === 'mono') opt.textContent = t('font.mono');
    }
  }
  // Language label and options
  if (langSelect) {
    const lbl = document.getElementById('langLabel');
    if (lbl) lbl.textContent = t('label.language');
    for (const opt of langSelect.options) {
      if (opt.value === 'en') opt.textContent = t('lang.en');
      if (opt.value === 'ko') opt.textContent = t('lang.ko');
    }
  }
  // Prev/Next button labels
  if (prevBtn) prevBtn.textContent = t('btn.prev');
  if (nextBtn) nextBtn.textContent = t('btn.next');
}

function changeLanguage(lang) {
  setLanguage(lang);
  if (langSelect) langSelect.value = lang;
  applyUiTranslations();
  // Also update current position display and pagination toggle
  updateNav();
}

// (duplicate helpers removed)
