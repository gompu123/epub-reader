// EPUB parser: container.xml + OPF + TOC (nav or NCX)
import { ZipReader } from './zip.js';

/** Utility: join and normalize paths relative to a base path */
export function joinPath(baseDir, rel) {
  if (!baseDir) return rel;
  const stack = baseDir.replace(/\\/g, '/').split('/').filter(Boolean);
  const parts = rel.replace(/\\/g, '/').split('/');
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop(); else stack.push(p);
  }
  return stack.join('/');
}

export class EpubBook {
  constructor(zip, meta) {
    this.zip = zip;
    this.opfPath = meta.opfPath;
    this.opfDir = meta.opfDir; // dir of OPF; for resolving relative resources
    this.metadata = meta.metadata; // title, creator, etc.
    this.manifest = meta.manifest; // id -> {href, mediaType, properties}
    this.spine = meta.spine; // [{idref, linear}]
    this.toc = meta.toc; // tree [{label, href, children}]
    this.progression = meta.progression || 'ltr';
    this._blobUrlCache = new Map(); // path -> blob URL
  }

  get spineLength() { return this.spine.length; }

  /** Return manifest item by id */
  itemById(id) { return this.manifest.get(id); }

  /** Return absolute resource path for a manifest item or relative path */
  resolvePath(rel) { return joinPath(this.opfDir, rel); }

  /** Get blob URL for a resource path (cached) */
  async getBlobUrlByPath(path, type) {
    const abs = path;
    if (this._blobUrlCache.has(abs)) return this._blobUrlCache.get(abs);
    const blob = await this.zip.blob(abs, type);
    const url = URL.createObjectURL(blob);
    this._blobUrlCache.set(abs, url);
    return url;
  }

  /** Build a mapping of known resource paths to blob URLs for quick rewrite */
  async buildResourceUrlMap() {
    const map = new Map();
    for (const [, item] of this.manifest.entries()) {
      const full = this.resolvePath(item.href);
      const url = await this.getBlobUrlByPath(full, item.mediaType);
      map.set(full, url);
    }
    return map;
  }
}

/** Parse an EPUB file selected by user into an EpubBook */
export async function openEpubFromFile(file) {
  const zip = await ZipReader.fromFile(file);
  // 1) container.xml
  const containerXml = await zip.text('META-INF/container.xml');
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, 'application/xml');
  const rootfile = containerDoc.querySelector('rootfile');
  if (!rootfile) throw new Error('Invalid container.xml: no rootfile');
  const opfPath = rootfile.getAttribute('full-path');
  if (!opfPath) throw new Error('Invalid container.xml: missing full-path');
  const opfDir = opfPath.split('/').slice(0, -1).join('/');
  // 2) OPF package
  const opfText = await zip.text(opfPath);
  const opf = parser.parseFromString(opfText, 'application/xml');
  const pkg = opf.querySelector('package');
  if (!pkg) throw new Error('Invalid OPF: missing <package>');
  const metadata = readMetadata(opf);
  const { manifest, navId } = readManifest(opf);
  const { spine, progression, ncxId } = readSpine(opf);
  const toc = await readToc({ zip, opfDir, manifest, navId, ncxId, resolve: (p) => joinPath(opfDir, p) });
  return new EpubBook(zip, { opfPath, opfDir, metadata, manifest, spine, toc, progression });
}

function readMetadata(opf) {
  const md = opf.querySelector('metadata');
  const pick = (sel) => md?.querySelector(sel)?.textContent?.trim() || '';
  return {
    title: pick('title, dc\\:title'),
    creator: pick('creator, dc\\:creator'),
    language: pick('language, dc\\:language'),
    publisher: pick('publisher, dc\\:publisher'),
  };
}

function readManifest(opf) {
  const m = new Map();
  let navId = null;
  for (const it of opf.querySelectorAll('manifest > item')) {
    const id = it.getAttribute('id');
    const href = it.getAttribute('href');
    const mediaType = it.getAttribute('media-type') || it.getAttribute('mediaType');
    const properties = (it.getAttribute('properties') || '').split(/\s+/).filter(Boolean);
    if (properties.includes('nav')) navId = id;
    if (id && href) m.set(id, { id, href, mediaType, properties });
  }
  return { manifest: m, navId };
}

function readSpine(opf) {
  const s = [];
  let progression = opf.querySelector('spine')?.getAttribute('page-progression-direction') || 'ltr';
  const ncxId = opf.querySelector('spine')?.getAttribute('toc') || null; // EPUB2
  for (const it of opf.querySelectorAll('spine > itemref')) {
    s.push({ idref: it.getAttribute('idref'), linear: it.getAttribute('linear') !== 'no' });
  }
  return { spine: s, progression, ncxId };
}

async function readToc({ zip, opfDir, manifest, navId, ncxId, resolve }) {
  // EPUB 3: XHTML nav
  if (navId && manifest.has(navId)) {
    const navItem = manifest.get(navId);
    const navPath = resolve(navItem.href);
    const navText = await zip.text(navPath);
    const doc = new DOMParser().parseFromString(navText, 'application/xhtml+xml');
    const navEl = doc.querySelector('nav[epub\\:type="toc"], nav[role="doc-toc"], nav');
    if (navEl) {
      const list = navEl.querySelector('ol, ul');
      if (list) return readTocList(list, opfDir);
    }
  }
  // EPUB 2: NCX
  if (ncxId && manifest.has(ncxId)) {
    const ncxItem = manifest.get(ncxId);
    const ncxPath = resolve(ncxItem.href);
    const ncxText = await zip.text(ncxPath);
    const ncx = new DOMParser().parseFromString(ncxText, 'application/xml');
    const navMap = ncx.querySelector('navMap');
    if (navMap) return readNcxMap(navMap, opfDir);
  }
  // Fallback: a flat TOC using spine order
  const flat = [];
  for (const { idref } of manifest.size ? Array.from(manifest.keys()).map(k => ({ idref: k })) : []) {
    const it = manifest.get(idref);
    if (it?.href?.match(/\.x?html?$/i)) flat.push({ label: it.href, href: joinPath(opfDir, it.href), children: [] });
  }
  return flat;
}

function readTocList(listEl, opfDir) {
  const items = [];
  for (const li of listEl.children) {
    const a = li.querySelector(':scope > a');
    if (!a) continue;
    const href = a.getAttribute('href') || '';
    const label = (a.textContent || '').trim();
    const childList = li.querySelector(':scope > ol, :scope > ul');
    items.push({
      label,
      href: joinPath(opfDir, href),
      children: childList ? readTocList(childList, opfDir) : [],
    });
  }
  return items;
}

function readNcxMap(navMap, opfDir) {
  const walk = (node) => {
    const out = [];
    for (const np of node.querySelectorAll(':scope > navPoint')) {
      const label = np.querySelector('navLabel > text')?.textContent?.trim() || '';
      const src = np.querySelector('content')?.getAttribute('src') || '';
      out.push({ label, href: joinPath(opfDir, src), children: walk(np) });
    }
    return out;
  };
  return walk(navMap);
}

/**
 * Rewrite a chapter HTML document to inline styles and map resource URLs to blob URLs.
 * - Removes <script>
 * - Inlines <link rel="stylesheet">
 * - Rewrites media src/href to object URLs
 */
export async function prepareChapterHtml({ book, chapterPath, htmlText }) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'application/xhtml+xml');
  // Remove scripts for safety
  doc.querySelectorAll('script').forEach(s => s.remove());

  // Inline stylesheets
  const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"][href]'));
  for (const link of links) {
    const href = link.getAttribute('href');
    if (!href) continue;
    const cssPath = joinPath(chapterPath.split('/').slice(0, -1).join('/'), href);
    try {
      const cssText = new TextDecoder('utf-8').decode(await book.zip.read(cssPath));
      const inlined = await rewriteCssUrls(cssText, cssPath, book);
      const style = doc.createElement('style');
      style.setAttribute('data-inlined-from', href);
      style.textContent = inlined;
      link.replaceWith(style);
    } catch (e) {
      // If missing, just drop the link to avoid network errors
      link.remove();
    }
  }

  // Media elements to rewrite
  const mediaSelectors = [
    'img[src]', 'svg image[href]', 'image[xlink\\:href]', 'audio[src]', 'video[src]', 'source[src]'
  ];
  for (const el of doc.querySelectorAll(mediaSelectors.join(','))) {
    const attr = el.hasAttribute('src') ? 'src' : (el.hasAttribute('href') ? 'href' : 'xlink:href');
    const val = el.getAttribute(attr);
    if (!val || val.startsWith('data:') || val.startsWith('http')) continue;
    const resPath = joinPath(chapterPath.split('/').slice(0, -1).join('/'), val);
    try {
      const url = await book.getBlobUrlByPath(resPath);
      el.setAttribute(attr, url);
    } catch {
      // ignore missing
    }
  }

  // Add a base reading style for readability
  const baseStyle = doc.createElement('style');
  baseStyle.textContent = `
    :root {
      --reader-font: 100%;
      --reader-line-height: 1.7;
      --reader-body-max: 42rem;
      --reader-bg: #0b0e12;
      --reader-fg: #e6edf3;
      --reader-link: #2f81f7;
      --reader-page-margin: 24px;
      --reader-gap: 24px;
      --viewport-w: 100vw;
      --reader-font-family: inherit;
    }
    html, body { background: var(--reader-bg); color: var(--reader-fg); }
    body { margin: 1.5rem auto; max-width: var(--reader-body-max); line-height: var(--reader-line-height); font-size: var(--reader-font); font-family: var(--reader-font-family); }
    img, svg, video, audio { max-width: 100%; height: auto; }
    a { color: var(--reader-link); }
    h1,h2,h3 { color: var(--reader-fg); }

    /* Pagination styles activated by .paginated on <html> */
    html.paginated, html.paginated body { height: 100%; overflow: hidden; }
    html.paginated body { margin: 0; max-width: none; }
    html.paginated #_epubWrap {
      box-sizing: border-box;
      height: 100%;
      padding: var(--reader-page-margin);
      column-width: calc(var(--viewport-w) - (var(--reader-page-margin) * 2));
      column-gap: var(--reader-gap);
    }
    html.paginated #_epubWrap img, html.paginated #_epubWrap video { break-inside: avoid; }
  `;
  doc.head?.appendChild(baseStyle);

  // Serialize back to string
  const serializer = new XMLSerializer();
  let html = serializer.serializeToString(doc);
  // Ensure doctype for HTML if missing (some EPUBs are XHTML)
  if (!html.startsWith('<!DOCTYPE')) {
    html = '<!DOCTYPE html>' + html;
  }
  return html;
}

async function rewriteCssUrls(cssText, cssPath, book) {
  // Replace url(...) references by resolving relative to cssPath
  const urlRe = /url\(([^)]+)\)/g;
  const tasks = [];
  const parts = [];
  let last = 0;
  let m;
  while ((m = urlRe.exec(cssText))) {
    parts.push(cssText.slice(last, m.index));
    last = urlRe.lastIndex;
    let raw = m[1].trim().replace(/^['"]|['"]$/g, '');
    if (raw.startsWith('data:') || raw.startsWith('http')) {
      parts.push(`url(${m[1]})`);
      continue;
    }
    const resPath = joinPath(cssPath.split('/').slice(0, -1).join('/'), raw);
    tasks.push(book.getBlobUrlByPath(resPath).then(url => parts.push(`url(${JSON.stringify(url)})`)).catch(() => parts.push(`url(${JSON.stringify(raw)})`)));
  }
  parts.push(cssText.slice(last));
  await Promise.all(tasks);
  return parts.join('');
}
