EPUB Reader (Browser)

Features
- Open `.epub` files: Loads in-browser via a minimal ZIP reader (stored + deflate).
- EPUB 2.0 & 3.x: Parses OPF; TOC from XHTML `nav` (EPUB3) or NCX (EPUB2).
- Navigation: Table of Contents, previous/next chapter, internal link handling.
- Readability: Clean, accessible UI; adjustable font size/line-height/margins; scripts stripped from content; resources inlined/mapped to safe blob URLs.
- Layouts: Works with reflowable content; basic fixed-layout display within the viewport.
- Pagination: Per-viewport columns with page-turns; toggle Page/Scroll.
- Themes: Dark, Sepia, and Light themes affecting both UI and content.
- Fonts: Choose Publisher (default), Serif, Sans-serif, Dyslexic-friendly, or Monospace.
- Custom Fonts: Add your own `.ttf/.otf/.woff/.woff2` and apply it.
- Translations: UI available in English and Korean; language selector with persistence.
- Persistence: Remembers your place and preferences per file using `localStorage`.

Quick Start
1) Open `index.html` in a modern browser (Chromium/Edge/Safari 16.4+/Firefox 113+ recommended).
2) Click “Open EPUB” and choose a `.epub` file.
3) Use TOC or Prev/Next to navigate; A-/A+ to change text size.
4) Toggle Page/Scroll; in Page mode use Prev/Next (or TOC) to turn pages.
5) Adjust line-height (LH-/LH+), margins (M-/M+), Font (Publisher/Serif/Sans/etc.), and Theme.
6) Use “Add Font” to load a custom font; it appears under the Font menu (Custom group) and persists for future sessions.
7) Set Language to English or 한국어 from the toolbar.

Notes
- Browser requirement: The ZIP reader uses the Compression Streams API (`DecompressionStream('deflate-raw')`). If unavailable, opening deflated EPUBs will fail with a clear error. Try a current Chromium-based browser.
- Security: All scripts inside EPUB content are removed; the content renders in a sandboxed iframe of the same origin for link interception.
- Limitations: CSS url() rewriting is best‑effort; uncommon asset schemes may require additional handlers. No DRM support. Custom fonts are stored in localStorage as data URLs and count toward its size limit; clear site data to remove them.

Files
- `index.html`: App shell/UI.
- `styles.css`: App styling with accessible defaults.
- `src/zip.js`: Minimal ZIP reader (stored + deflate).
- `src/epub.js`: EPUB parser (container.xml, OPF, nav/NCX) + chapter preparation.
- `src/reader.js`: UI glue (loading, TOC, navigation, rendering).

Validation (how to verify)
- Open EPUB: Load a known good EPUB (e.g., an EPUB3 sample). Expect title in TOC, first chapter rendered without console errors.
- TOC: Click various TOC entries (including nested). Expect navigation to the correct chapter and fragment, if present.
- Prev/Next: Use buttons to move between pages (Page mode) and chapters. Expect position indicator (e.g., “Page 3 of 10 • Chapter 2 of 12”) to update.
- Internal Links: Click links within content that point to other chapters/anchors. Expect navigation and in-chapter scroll to targets.
- Readability: Use A-/A+, LH-/LH+, and M-/M+. Expect content to resize, re-paginate, and remain responsive.
- Fonts: Switch Font family in the toolbar. Expect the chapter text to update accordingly and pagination to adjust.
- Custom Fonts: Click “Add Font”, pick a font file. Expect it to appear in the Font menu, apply correctly to content, and re-paginate.
- Themes: Switch between Dark/Sepia/Light. Expect both UI and content background/foreground/link colors to update.
- Persistence: Reload the page, reopen the same EPUB. Expect it to restore theme/pagination preferences and resume at the saved page within the last-read chapter.
- Translations: Switch Language. Expect all UI labels to update immediately and persist across reloads.
