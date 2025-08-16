// AI translation providers (OpenAI and Google Gemini)
// These functions call public APIs directly from the browser. CORS may apply.

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function translateWithOpenAI(texts, targetLang, apiKey, baseUrl = 'https://api.openai.com', model = 'gpt-5-nano') {
  if (!apiKey) throw new Error('Missing OpenAI API key');
  const system = `You are a translation engine. Translate the given array of sentences to ${targetLang}. Return ONLY a JSON array of strings, same length and order.`;
  const user = JSON.stringify(texts);
  const url = baseUrl.replace(/\/$/, '') + '/v1/chat/completions';
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
    // temperature omitted to use model default; some models only support default
  };
  const data = await fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error('OpenAI: empty response');
  try {
    const out = JSON.parse(content);
    if (!Array.isArray(out) || out.length !== texts.length) throw new Error('Unexpected output shape');
    return out.map(String);
  } catch (e) {
    throw new Error('OpenAI: failed to parse JSON output');
  }
}

export async function translateWithGemini(texts, targetLang, apiKey, model = 'gemini-2.5-flash-lite') {
  if (!apiKey) throw new Error('Missing Gemini API key');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `Translate the following JSON array of sentences to ${targetLang}. Return ONLY the translated JSON array.`;
  const contents = [
    { role: 'user', parts: [{ text: prompt + "\n\n" + JSON.stringify(texts) }] },
  ];
  const data = await fetchJson(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents }),
  });
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('')?.trim();
  if (!text) throw new Error('Gemini: empty response');
  try {
    const out = JSON.parse(text);
    if (!Array.isArray(out) || out.length !== texts.length) throw new Error('Unexpected output shape');
    return out.map(String);
  } catch (e) {
    throw new Error('Gemini: failed to parse JSON output');
  }
}
