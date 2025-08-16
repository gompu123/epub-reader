// Lightweight content translation utilities
// - GlossaryTranslator: applies user-provided string/regex mappings to text nodes
// - translateDocument: orchestrates translation for a given document

/** Escape a string for use in a RegExp */
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Build replacers from a glossary input */
function buildReplacers(glossary) {
  const replacers = [];
  if (Array.isArray(glossary)) {
    for (const entry of glossary) {
      if (!entry) continue;
      if (entry.pattern) {
        try {
          const re = new RegExp(entry.pattern, entry.flags || 'g');
          replacers.push({ type: 'regex', re, replace: entry.replace ?? '' });
        } catch {}
      } else if (entry.from != null) {
        const re = new RegExp(escapeRegExp(String(entry.from)), 'g');
        replacers.push({ type: 'literal', re, replace: entry.to ?? '' });
      }
    }
  } else if (glossary && typeof glossary === 'object') {
    for (const [from, to] of Object.entries(glossary)) {
      const re = new RegExp(escapeRegExp(String(from)), 'g');
      replacers.push({ type: 'literal', re, replace: String(to) });
    }
  }
  return replacers;
}

/** Iterate text nodes under root (skipping script/style) */
function* iterTextNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.parentElement) return NodeFilter.FILTER_REJECT;
      const tag = node.parentElement.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let n;
  while ((n = walker.nextNode())) yield n;
}

export class GlossaryTranslator {
  constructor(glossary) {
    this.replacers = buildReplacers(glossary);
  }

  translateText(text) {
    let out = text;
    for (const r of this.replacers) {
      out = out.replace(r.re, r.replace);
    }
    return out;
  }

  translateDocument(doc) {
    let changed = 0;
    for (const tn of iterTextNodes(doc.body || doc)) {
      const before = tn.nodeValue;
      const after = this.translateText(before);
      if (after !== before) { tn.nodeValue = after; changed++; }
    }
    return { changed };
  }
}

/** Translate a document using a provider. Returns summary. */
export async function translateDocument(doc, options) {
  const { glossary, provider, targetLang, openai, gemini, batchSize = 40, minLen = 1, aiGranularity = 'paragraphs' } = options || {};
  // Glossary path
  if (provider === 'glossary' || (provider == null && glossary)) {
    const gt = new GlossaryTranslator(glossary);
    return gt.translateDocument(doc);
  }
  // AI providers path: collect text nodes, batch, translate, apply
  if (provider === 'openai' || provider === 'gemini') {
    const lang = targetLang || 'en';
    let changed = 0;
    if (aiGranularity === 'document') {
      const html = (doc.body || doc).innerHTML;
      const out = await translateHtmlChunks([html], { provider, lang, openai, gemini });
      if (out && out[0] && out[0] !== html) {
        const sanitized = sanitizeHtml(out[0]);
        (doc.body || doc).innerHTML = sanitized;
        changed++;
      }
      return { changed };
    }
    // paragraphs mode
    const blocks = Array.from((doc.body || doc).querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, dt, dd'));
    const htmls = blocks.map(el => el.innerHTML);
    // Batch the blocks to avoid huge single request
    for (let start = 0; start < htmls.length; start += batchSize) {
      const batch = htmls.slice(start, start + batchSize);
      const out = await translateHtmlChunks(batch, { provider, lang, openai, gemini });
      for (let j = 0; j < out.length; j++) {
        const idx = start + j;
        if (blocks[idx] && typeof out[j] === 'string' && out[j] !== htmls[idx]) {
          blocks[idx].innerHTML = sanitizeHtml(out[j]);
          changed++;
        }
      }
    }
    return { changed };
  }
  return { changed: 0 };
}

async function translateHtmlChunks(chunks, { provider, lang, openai, gemini }) {
  if (provider === 'openai') {
    const { translateWithOpenAI } = await import('./ai_translate.js');
    return translateWithOpenAI(chunks, lang, openai?.apiKey, openai?.baseUrl, openai?.model, 'html');
  } else {
    const { translateWithGemini } = await import('./ai_translate.js');
    return translateWithGemini(chunks, lang, gemini?.apiKey, gemini?.model, 'html');
  }
}

function sanitizeHtml(html) {
  // Basic sanitization: remove any <script> tags
  try {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll('script').forEach(s => s.remove());
    return tpl.innerHTML;
  } catch {
    return html;
  }
}
