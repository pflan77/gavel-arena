// Thin wrapper over the xAI API. The key stays on the server; the browser never sees it.
// Endpoints checked against the official docs on 2026-12-08:
//   POST /v1/responses          (text + structured outputs via text.format json_schema)
//   POST /v1/stt                (multipart, file field last)
//   POST /v1/tts                (JSON in, raw audio bytes out)
//   POST /v1/images/generations
const BASE = 'https://api.x.ai/v1';

export const cfg = {
  key: () => process.env.XAI_API_KEY || '',
  fastModel: () => process.env.GAVEL_FAST_MODEL || 'grok-4.20-0309-non-reasoning',
  judgeModel: () => process.env.GAVEL_JUDGE_MODEL || 'grok-4.20-0309-non-reasoning', // 1-2 s per exchange; bigger models took 5-25 s
  verdictModel: () => process.env.GAVEL_VERDICT_MODEL || 'grok-4.20-0309-non-reasoning', // grok-4.7 writes a slightly richer card but takes 9-12 s
  mock: () => !process.env.XAI_API_KEY || process.env.GAVEL_MOCK === '1',
};

function headers(extra = {}) {
  return { Authorization: `Bearer ${cfg.key()}`, ...extra };
}

async function post(path, init, timeoutMs) {
  const res = await fetch(BASE + path, { method: 'POST', ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`xAI ${path} ${res.status}: ${body.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

function outputText(json) {
  if (typeof json.output_text === 'string' && json.output_text) return json.output_text;
  const parts = [];
  for (const item of json.output || []) {
    if (item.type !== 'message') continue;
    for (const c of item.content || []) {
      if ((c.type === 'output_text' || c.type === 'text') && c.text) parts.push(c.text);
    }
  }
  return parts.join('').trim();
}

// messages: [{role:'system'|'user'|'assistant', content:string}]
export async function respond({ messages, model, schema, schemaName, maxTokens = 400, timeoutMs = 25000, effort }) {
  const body = { model: model || cfg.fastModel(), input: messages, max_output_tokens: maxTokens, store: false };
  if (effort) body.reasoning = { effort };
  if (schema) body.text = { format: { type: 'json_schema', name: schemaName || 'result', schema } };
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await post('/responses', { headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) }, timeoutMs);
      const text = outputText(await res.json());
      if (!text) throw new Error('empty response');
      return schema ? JSON.parse(text) : text;
    } catch (e) {
      lastErr = e;
      if (e.name === 'TimeoutError' || e.name === 'AbortError') break; // callers have their own fallbacks; don't double the wait
      // Unknown model id or unsupported option: fall back to the flagship once.
      if (attempt === 0 && (e.status === 404 || e.status === 400)) {
        if (body.model !== cfg.fastModel()) body.model = cfg.fastModel();
        else { delete body.store; delete body.reasoning; }
      }
    }
  }
  throw lastErr;
}

export async function transcribe(buffer, mime) {
  const ext = /mp4|m4a|aac/.test(mime) ? 'mp4' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : 'webm';
  const form = new FormData();
  form.append('language', 'en');
  form.append('file', new Blob([buffer], { type: mime || 'audio/webm' }), `turn.${ext}`); // file must be last
  const res = await post('/stt', { headers: headers(), body: form }, 20000);
  const json = await res.json();
  return (json.text || '').trim();
}

export async function speak(text, voice) {
  const res = await post('/tts', {
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text, voice_id: voice || 'eve', language: 'en', output_format: { codec: 'mp3', sample_rate: 24000, bit_rate: 96000 } }),
  }, 20000);
  const type = res.headers.get('content-type') || '';
  if (type.includes('json')) {
    const j = await res.json();
    return { buffer: Buffer.from(j.audio, 'base64'), type: j.content_type || 'audio/mpeg' };
  }
  return { buffer: Buffer.from(await res.arrayBuffer()), type: type || 'audio/mpeg' };
}

export async function listVoices() {
  const res = await fetch(BASE + '/tts/voices', { headers: headers(), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`voices ${res.status}`);
  return (await res.json()).voices || [];
}

export async function image(prompt, aspect = '3:4') {
  const res = await post('/images/generations', {
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model: process.env.GAVEL_IMAGE_MODEL || 'grok-imagine-image-2.0', prompt, n: 1, aspect_ratio: aspect, response_format: 'b64_json' }),
  }, 120000);
  const j = await res.json();
  return Buffer.from(j.data[0].b64_json, 'base64');
}
