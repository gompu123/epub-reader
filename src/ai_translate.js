// AI translation providers (OpenAI and Google Gemini)
// These functions call public APIs directly from the browser. CORS may apply.

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function translateWithOpenAI(texts, targetLang, apiKey, baseUrl = 'https://api.openai.com', model = 'gpt-5-nano', contentType = 'text') {
  if (!apiKey) throw new Error('Missing OpenAI API key');
  const unit = contentType === 'html' ? 'HTML fragments' : 'sentences';
  const system = `You are a translation engine. Translate the given JSON array of ${unit} to ${targetLang}. Preserve all HTML tags/attributes when present; only translate human-readable text. Respond strictly in JSON matching the provided schema.`;
  const url = baseUrl.replace(/\/$/, '') + '/v1/responses';
  const instructions = `${system}\n\nINPUT:\n${JSON.stringify(texts)}`;
  const body = {
    model,
    input: instructions,
    text: {
      format: {
        type: 'json_object'
      }
    }
  };
  const data = await fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  // Prefer parsed structured output if present
  const parsed =
    data?.output?.[0]?.content?.find?.(c => c.parsed)?.parsed ||
    data?.output?.[0]?.content?.find?.(c => c.json)?.json ||
    data?.response?.output?.[0]?.content?.find?.(c => c.parsed)?.parsed ||
    data?.response?.output?.[0]?.content?.find?.(c => c.json)?.json;
  if (parsed && Array.isArray(parsed.translations)) {
    return normalizeOutput(parsed.translations, texts);
  }
  // Fallback to raw text aggregation if provider didn't honor schema
  const rawText = (
    (data?.output && extractTextFromOutput(data.output)) ||
    (data?.content && extractTextFromOutput(data.content)) ||
    ''
  ).trim();
  const out = safeExtractJsonArray(rawText, texts.length);
  return normalizeOutput(out, texts);
}

export async function translateWithGemini(texts, targetLang, apiKey, model = 'gemini-2.5-flash-lite', contentType = 'text') {
  if (!apiKey) throw new Error('Missing Gemini API key');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const unit = contentType === 'html' ? 'HTML fragments' : 'sentences';
  const prompt = `Translate the following JSON array of ${unit} to ${targetLang}. Preserve all HTML tags/attributes when present; only translate human-readable text. Return ONLY the translated JSON array.`;
  const contents = [
    { role: 'user', parts: [{ text: prompt + "\n\n" + JSON.stringify(texts) }] },
  ];
  const data = await fetchJson(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents }),
  });
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('')?.trim();
  if (!text) throw new Error('Gemini: empty response');
  const out = safeExtractJsonArray(text, texts.length);
  return normalizeOutput(out, texts);
}

function normalizeOutput(out, originalTexts) {
  // If parsing failed entirely, fall back to originals
  if (!Array.isArray(out)) {
    console.warn('AI translate: falling back to original texts due to unparsable output');
    return originalTexts.slice();
  }
  // Ensure length matches; pad/truncate with originals
  const res = originalTexts.slice();
  for (let i = 0; i < Math.min(out.length, originalTexts.length); i++) res[i] = String(out[i] ?? originalTexts[i]);
  return res;
}

function safeExtractJsonArray(s, expectedLen) {
  // 1) direct JSON parse
  try {
    const j = JSON.parse(s);
    if (Array.isArray(j)) return j;
    // sometimes returns object with field
    if (j && Array.isArray(j.result)) return j.result;
    if (j && Array.isArray(j.translations)) return j.translations;
  } catch { }
  // 2) fenced code block ```json ... ```
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) {
    try {
      const j = JSON.parse(fence[1]);
      if (Array.isArray(j)) return j;
      if (j && Array.isArray(j.result)) return j.result;
      if (j && Array.isArray(j.translations)) return j.translations;
    } catch { }
  }
  // 3) bracket extraction: find top-level JSON array
  const start = s.indexOf('[');
  if (start !== -1) {
    let i = start, depth = 0, inStr = false, esc = false;
    for (; i < s.length; i++) {
      const ch = s[i];
      if (inStr) {
        if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '[') depth++;
        else if (ch === ']') {
          depth--; if (depth === 0) { const sub = s.slice(start, i + 1); try { const j = JSON.parse(sub); if (Array.isArray(j)) return j; } catch { } break; }
        }
      }
    }
    // 4) last resort: split lines when count matches
    const lines = s.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    if (expectedLen && lines.length === expectedLen) return lines;
    return null;
  }
}

function extractTextFromOutput(output) {
  try {
    // Expect array of items with content array => { type: 'output_text', text }
    const parts = [];
    for (const item of output || []) {
      const content = item?.content || [];
      for (const c of content) {
        if (typeof c.text === 'string') parts.push(c.text);
      }
    }
    return parts.join('\n');
  } catch {
    return '';
  }
}
