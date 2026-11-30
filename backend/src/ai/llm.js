// Client minimal pentru LLM-uri (Gemini sau OpenAI) care returnează JSON.
// Folosit de analiza de conținut (analyzers/contentAi.js) și de remediator.
// Cheia vine din parametru sau din GEMINI_API_KEY / OPENAI_API_KEY (.env).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent } from 'undici';

// Încarcă automat .env din rădăcina proiectului sau din backend/
function loadEnvAutomatically(overwrite = false) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', '.env'),
    path.resolve(__dirname, '..', '..', '.env'),
  ];
  for (const envPath of candidates) {
    try {
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf-8');
        for (const line of content.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx === -1) continue;
          const key = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
          if (key && (overwrite || !process.env[key])) {
            process.env[key] = val;
          }
        }
      }
    } catch {
      // ignore env read errors
    }
  }
}
loadEnvAutomatically();

const DEFAULT_TIMEOUT_MS = 30_000;

// Elimină și limitele HTTP implicite, inclusiv când fetch transmite propriile valori.
class UnlimitedResponseAgent extends Agent {
  dispatch(options, handler) {
    return super.dispatch({ ...options, headersTimeout: 0, bodyTimeout: 0 }, handler);
  }
}
const unlimitedResponseAgent = new UnlimitedResponseAgent();

function requestTiming(timeoutMs) {
  return timeoutMs === null
    ? { dispatcher: unlimitedResponseAgent }
    : { signal: AbortSignal.timeout(timeoutMs) };
}

export class AiGenerationError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message, { cause });
    this.name = 'AiGenerationError';
    this.status = status;
  }
}

async function apiError(res, provider) {
  const payload = await res.json().catch(() => null);
  const error = payload?.error;
  const errMsg = String(error?.message || '');
  const disabled = error?.details?.some?.((detail) => detail.reason === 'SERVICE_DISABLED')
    || /has not been used.*or it is disabled|API.*is disabled/i.test(errMsg);
  let message;
  if (/data policy|privacy|free model/i.test(errMsg)) {
    message = `${provider}: Pentru a folosi modelele gratuite (:free) pe OpenRouter, activează opțiunea „Enable free endpoints that may train on inputs” din https://openrouter.ai/settings/privacy și încearcă din nou.`;
  } else if (disabled) {
    message = `${provider}: API-ul este dezactivat în proiectul Google Cloud asociat cheii. Activează API-ul ${provider === 'Vertex AI' ? 'Vertex AI (aiplatform.googleapis.com)' : 'Gemini (generativelanguage.googleapis.com)'}, așteaptă câteva minute și încearcă din nou.`;
  } else if (res.status === 401 || (res.status === 400 && /API.?key/i.test(errMsg))) {
    message = `${provider}: cheia API este invalidă sau expirată. Actualizează cheia configurată și încearcă din nou.`;
  } else if (res.status === 402) {
    message = `${provider}: modelul selectat necesită credit sau contul are balanța 0. Folosește un model cu sufixul :free sau openrouter/free.`;
  } else if (res.status === 403) {
    message = `${provider}: acces refuzat. Verifică permisiunile și restricțiile cheii API în proiectul asociat.`;
  } else if (res.status === 429) {
    message = `${provider}: limita de cereri gratuite pe minut a fost atinsă temporar (${errMsg || 'HTTP 429'}). Reîncearcă în câteva secunde.`;
  } else if (res.status === 404) {
    message = `${provider}: modelul configurat nu este disponibil (${errMsg || 'HTTP 404'}). Verifică https://openrouter.ai/settings/privacy dacă folosești un model :free.`;
  } else if (res.status >= 500) {
    message = `${provider}: serviciul este temporar indisponibil. Încearcă din nou mai târziu.`;
  } else {
    message = `${provider}: cererea de generare a fost respinsă (HTTP ${res.status}${errMsg ? ` — ${errMsg}` : ''}).`;
  }
  return new AiGenerationError(message, { status: res.status });
}

export function resolveApiKey(explicitKey) {
  if (!process.env.OPENROUTER_API_KEY) {
    loadEnvAutomatically(true);
  }
  return String(
    explicitKey ||
      process.env.OPENROUTER_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.OPENAI_API_KEY ||
      '',
  ).trim();
}

function parseJsonText(text) {
  const raw = String(text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(raw);
  } catch {
    const firstBrace = raw.indexOf('{');
    const lastBrace = raw.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(raw.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Răspunsul LLM nu conține JSON valid.');
  }
}

async function callOpenRouter(key, prompt, timeoutMs) {
  const preferredModel = process.env.OPENROUTER_MODEL || 'moonshotai/kimi-k2:free';
  const candidateModels = Array.from(
    new Set([
      preferredModel,
      'moonshotai/kimi-k2:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemma-3-27b-it:free',
      'mistralai/mistral-small-3.1-24b-instruct:free',
      'openrouter/free',
    ]),
  );

  // Per-model timeout (45s) care trece automat la următorul model în loc să arunce eroare imediat
  const perModelTimeout = timeoutMs === null ? 45_000 : Math.min(timeoutMs, 45_000);

  let lastErr = null;
  for (const model of candidateModels) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'http://localhost:4000',
          'X-Title': 'MarketFixer UX Redesign',
        },
        body: JSON.stringify({
          model,
          temperature: 0.25,
          max_tokens: 2800,
          reasoning: { effort: 'none', exclude: true },
          messages: [
            {
              role: 'system',
              content: 'Return ONLY a valid, compact JSON object without markdown code blocks or reasoning commentary.',
            },
            { role: 'user', content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(perModelTimeout),
      });

      if (!res.ok) {
        lastErr = await apiError(res, `OpenRouter (${model})`);
        if (res.status === 401) throw lastErr;
        continue;
      }

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) continue;
      return { data: parseJsonText(content), provider: `openrouter:${data?.model || model}` };
    } catch (err) {
      if (err instanceof AiGenerationError && err.status === 401) throw err;
      // Dacă un model gratuit e prea lent (TimeoutError), trecem la următorul model din listă!
      lastErr = err;
    }
  }

  throw lastErr || new Error('Apelul OpenRouter a eșuat.');
}

async function callOpenAi(key, prompt, timeoutMs) {
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
    ...requestTiming(timeoutMs),
  });
  if (!res.ok) {
    throw await apiError(res, 'OpenAI');
  }
  const data = await res.json();
  return { data: parseJsonText(data.choices?.[0]?.message?.content), provider: `openai:${model}` };
}

async function callGemini(key, prompt, timeoutMs) {
  // AI Studio emite și chei AQ.; prefixul nu identifică serviciul Google.
  // Vertex Express se activează explicit prin GEMINI_API_BACKEND=vertex.
  const useVertex = process.env.GEMINI_API_BACKEND === 'vertex';
  const defaultModel = useVertex ? 'gemini-2.5-flash' : 'gemini-flash-latest';
  const preferredModel = process.env.GEMINI_MODEL || defaultModel;
  const models = Array.from(new Set([preferredModel, defaultModel]));

  const endpoints = [];
  if (useVertex) {
    for (const m of models) {
      endpoints.push({
        model: m,
        url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${m}:generateContent`,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      });
      endpoints.push({
        model: m,
        url: `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${m}:generateContent`,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      });
    }
  } else {
    for (const m of models) {
      endpoints.push({
        model: m,
        url: `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      });
    }
  }

  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep.url, {
        method: 'POST',
        headers: ep.headers,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
        }),
        ...requestTiming(timeoutMs),
      });
      if (!res.ok) {
        lastErr = await apiError(res, useVertex ? 'Vertex AI' : 'Gemini');
        if (res.status !== 404 && res.status < 500) throw lastErr;
        continue;
      }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts ?? [];
      const nonThoughtParts = parts.filter((p) => !p?.thought && typeof p?.text === 'string');
      const text = (nonThoughtParts.length ? nonThoughtParts : parts)
        .map((p) => p?.text ?? '')
        .join('\n');
      return { data: parseJsonText(text), provider: `gemini:${ep.model}` };
    } catch (err) {
      if (err instanceof AiGenerationError && err.status !== 404 && err.status < 500) throw err;
      if (err.name === 'TimeoutError' || err.name === 'AbortError') throw err;
      lastErr = err;
    }
  }
  throw lastErr || new Error('Apelul Gemini a eșuat.');
}

/**
 * Citește textul vizibil din imagini (OCR) printr-un model de vizualizare pe OpenRouter.
 * Opțional: dacă nu există cheie OpenRouter sau niciun model nu răspunde, returnează listă goală.
 */
export async function readImagesText(imageUrls, { apiKey, timeoutMs = 12_000, maxModels = 1 } = {}) {
  const key = resolveApiKey(apiKey);
  const isOpenRouter =
    key && (key.startsWith('sk-or-') || key === String(process.env.OPENROUTER_API_KEY || '').trim());
  const urls = (imageUrls || []).filter((u) => /^https?:\/\//i.test(u)).slice(0, 6);
  if (!isOpenRouter || !urls.length) return { results: [], provider: null };

  const models = Array.from(
    new Set(
      [
        process.env.OPENROUTER_VISION_MODEL,
        'qwen/qwen2.5-vl-72b-instruct:free',
        'meta-llama/llama-4-maverick:free',
        'google/gemma-3-27b-it:free',
        'mistralai/mistral-small-3.1-24b-instruct:free',
      ].filter(Boolean),
    ),
  ).slice(0, maxModels + (process.env.OPENROUTER_VISION_MODEL ? 1 : 0));

  const instruction =
    `Transcrie exact textul vizibil din fiecare dintre cele ${urls.length} imagini, în ordinea primită. ` +
    'Nu traduce, nu interpreta, nu completa și nu inventa. Păstrează cifrele exact cum apar. ' +
    'Dacă o imagine nu conține text, folosește "". ' +
    'Returnează exclusiv JSON valid: {"images":[{"index":0,"text":""}]}';

  for (const model of models) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'http://localhost:4000',
          'X-Title': 'MarketFixer Image Text',
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: instruction },
                ...urls.map((url) => ({ type: 'image_url', image_url: { url } })),
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const parsed = parseJsonText(data?.choices?.[0]?.message?.content);
      const results = (Array.isArray(parsed?.images) ? parsed.images : [])
        .map((item, position) => {
          const index = Number.isInteger(item?.index) ? item.index : position;
          return { url: urls[index], text: String(item?.text || '').trim() };
        })
        .filter((item) => item.url && item.text);
      return { results, provider: `openrouter:${data?.model || model}` };
    } catch {
      // încercăm următorul model de vizualizare
    }
  }
  return { results: [], provider: null };
}

/**
 * Trimite promptul și returnează { data, provider }. Aruncă eroare dacă nu există cheie
 * sau dacă API-ul eșuează (apelantul decide fallback-ul).
 * timeoutMs: null așteaptă răspunsul fără limită; implicit, analiza rămâne limitată.
 */
export async function generateJson({ prompt, apiKey, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const key = resolveApiKey(apiKey);
  if (!key) {
    throw new Error('Nu există cheie API (OPENROUTER_API_KEY, GEMINI_API_KEY sau OPENAI_API_KEY).');
  }
  try {
    if (key.startsWith('sk-or-') || key === String(process.env.OPENROUTER_API_KEY || '').trim()) {
      return await callOpenRouter(key, prompt, timeoutMs);
    }
    if (key.startsWith('sk-')) {
      return await callOpenAi(key, prompt, timeoutMs);
    }
    return await callGemini(key, prompt, timeoutMs);
  } catch (cause) {
    if (cause instanceof AiGenerationError) throw cause;
    if (cause.name === 'TimeoutError' || cause.name === 'AbortError') {
      throw new AiGenerationError('Serviciul AI nu a răspuns în timpul disponibil. Încearcă din nou.', { cause });
    }
    if (cause instanceof TypeError) {
      throw new AiGenerationError('Conexiunea la serviciul AI a eșuat. Verifică accesul la internet și încearcă din nou.', { cause });
    }
    throw new AiGenerationError('Serviciul AI nu a returnat JSON valid pentru generare. Încearcă din nou.', { cause });
  }
}
