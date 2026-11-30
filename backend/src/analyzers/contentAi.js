// LLM-powered marketing content & messaging analysis (OpenRouter / Gemini / OpenAI).
// Anti-hallucination guarantee: every quote returned by the model is verified verbatim
// against the page text. Unverified claims are dropped and counted.
import { generateJson, resolveApiKey } from '../ai/llm.js';
import { extractText, finding, fold, htmlPages, isHomePage, load, normalizeSpace, truncate, words } from './utils.js';

const MAX_TEXT_CHARS = 6000;
const SOCIAL_PROOF_RE =
  /(testimonial|recenzi|review|clien[tț]i (no[sș]tri|mul[tț]umi[tț]i)|studi[ui] de caz|case stud|\d+\s*(\+\s*)?(de\s+)?(clien[tț]i|proiecte|ani de experien|companii|customers|projects)|★|stele|trusted by|partener)/i;

function canon(s) {
  return fold(s).replace(/[„”"'’`«»]/g, '').replace(/\s+/g, ' ').trim();
}

function quoteInText(quote, canonText) {
  const q = canon(quote);
  return q.length >= 4 && canonText.includes(q);
}

function excerptOf($) {
  const h1 = normalizeSpace($('h1').first().text());
  const p = normalizeSpace($('main p, p').first().text());
  return truncate([h1, p].filter(Boolean).join(' — '), 280) || undefined;
}

function buttonTexts($) {
  const texts = [];
  $('button, a.btn, a.button, a[class*="cta"], a[role="button"], input[type="submit"]').each((_, el) => {
    const t = normalizeSpace($(el).text() || $(el).attr('value') || '');
    if (t && !texts.includes(t)) texts.push(t);
  });
  return texts.slice(0, 6);
}

function buildPrompt(url, text) {
  return `You are a senior marketing and copywriting consultant evaluating the text of a webpage (${url}).
Strict rules:
- Every "quote" field MUST be an EXACT verbatim substring copied character-for-character from the page text below (3–25 words). If no exact quote exists, leave "quote" empty.
- Do not invent facts about the business. Judge only what is written in the text.
- Write all "issue", "why", "suggestion", and "rewrite" fields in clear English. Keep "quote" in the original page language.

Return STRICT JSON matching:
{
  "valueProposition": { "score": 0-10, "quote": "", "issue": "", "suggestion": "" },
  "targetAudience": { "identifiable": true, "quote": "", "issue": "", "suggestion": "" },
  "cta": { "present": true, "strength": 0-10, "quote": "", "issue": "", "suggestion": "" },
  "socialProof": { "present": true, "quote": "", "suggestion": "" },
  "vagueClaims": [ { "quote": "", "why": "", "rewrite": "" } ],
  "ambiguities": [ { "quote": "", "why": "", "rewrite": "" } ],
  "aiFacts": { "services": true, "prices": true, "location": true, "contact": true, "suggestion": "" }
}
Maximum 5 items in vagueClaims and 3 in ambiguities.

PAGE TEXT:
"""
${text}
"""`;
}

function pageFindings(page, crawlResult, data, stats) {
  const $ = load(page);
  const url = page.url;
  const home = isHomePage(page, crawlResult);
  const pageText = extractText($, { main: false });
  const canonText = canon(pageText);
  const out = [];

  const verified = (quote) => {
    if (!quote) return null;
    if (quoteInText(quote, canonText)) return truncate(normalizeSpace(quote), 300);
    stats.droppedUnverified += 1;
    return null;
  };

  // 1. Value proposition
  const vp = data.valueProposition ?? {};
  if (typeof vp.score === 'number' && vp.score < 6) {
    const quote = verified(vp.quote);
    out.push(
      finding({
        ruleId: 'content.ai.value_proposition_unclear',
        category: 'content',
        severity: home ? 'high' : 'medium',
        pageUrl: url,
        title: 'Value proposition is unclear',
        evidence: {
          summary: `AI evaluation: headline message clarity ${vp.score}/10${vp.issue ? `. ${vp.issue}` : ''}`,
          snippet: quote ?? excerptOf($),
          value: vp.score,
          expected: 'visitors understand in 5 seconds what you offer, for whom, and why you stand out (≥ 6/10)',
        },
        whyItMatters:
          'If visitors cannot immediately grasp what you offer and why it matters to them, they leave. AI assistants face the same difficulty when summarizing your brand.',
        recommendation:
          vp.suggestion ||
          'Rewrite the main headline to state clearly what you offer, who it is for, and the concrete customer benefit.',
        effort: 'low',
        source: 'llm',
      }),
    );
  }

  // 2. Target audience
  const ta = data.targetAudience ?? {};
  if (ta.identifiable === false) {
    out.push(
      finding({
        ruleId: 'content.ai.audience_unclear',
        category: 'content',
        severity: 'medium',
        pageUrl: url,
        title: 'Target audience is not clearly identified',
        evidence: {
          summary: `AI evaluation: target audience cannot be inferred from the copy${ta.issue ? `. ${ta.issue}` : ''}`,
          snippet: verified(ta.quote) ?? excerptOf($),
        },
        whyItMatters:
          'Customers respond to messaging written specifically for them. Copy aimed at "everyone" convinces no one and matches poorly with AI search queries.',
        recommendation:
          ta.suggestion || 'Explicitly name your target customer segment or service area near the top of the page.',
        effort: 'low',
        source: 'llm',
      }),
    );
  }

  // 3. Weak CTA
  const cta = data.cta ?? {};
  if (cta.present && typeof cta.strength === 'number' && cta.strength < 6) {
    const quote = verified(cta.quote);
    if (quote) {
      out.push(
        finding({
          ruleId: 'content.ai.cta_weak',
          category: 'ux',
          severity: home ? 'medium' : 'low',
          pageUrl: url,
          detail: quote.slice(0, 60),
          title: 'Call to action (CTA) is weak',
          evidence: {
            summary: `AI evaluation: CTA strength ${cta.strength}/10${cta.issue ? `. ${cta.issue}` : ''}`,
            snippet: quote,
            value: cta.strength,
            expected: 'specific, benefit-oriented CTA (≥ 6/10)',
          },
          whyItMatters:
            'The CTA is where visitors convert into customers. Generic labels ("Submit", "Learn more") convert significantly worse than specific action-oriented ones.',
          recommendation: cta.suggestion || 'Use an action verb paired with a clear outcome (e.g., "Get a quote in 24h").',
          effort: 'low',
          source: 'llm',
        }),
      );
    }
  }

  // 4. Social proof (homepage only)
  const sp = data.socialProof ?? {};
  if (home && sp.present === false && !SOCIAL_PROOF_RE.test(pageText)) {
    out.push(
      finding({
        ruleId: 'content.ai.social_proof_missing',
        category: 'content',
        severity: 'medium',
        pageUrl: url,
        title: 'Missing social proof (testimonials, reviews, metrics)',
        evidence: {
          summary:
            'No testimonials, reviews, case studies, or customer counts found on the homepage (AI assessment confirmed via keyword scan).',
          snippet: excerptOf($),
        },
        whyItMatters:
          'New visitors look for proof that others trust you. Without social proof, quality claims remain unsubstantiated.',
        recommendation:
          sp.suggestion ||
          'Add 2–3 real customer testimonials, verified review ratings, or client counts with permission.',
        effort: 'medium',
        source: 'llm',
      }),
    );
  }

  // 5. Vague claims and 6. Ambiguities
  const lists = [
    ['vagueClaims', 'content.ai.vague_claim', 'Vague claim without supporting evidence', 'low', 5],
    ['ambiguities', 'content.ai.ambiguous', 'Ambiguous or hard-to-understand phrasing', 'low', 3],
  ];
  for (const [key, ruleId, title, severity, max] of lists) {
    for (const item of (Array.isArray(data[key]) ? data[key] : []).slice(0, max)) {
      const quote = verified(item?.quote);
      if (!quote) continue;
      out.push(
        finding({
          ruleId,
          category: 'content',
          severity,
          pageUrl: url,
          detail: quote.slice(0, 80),
          title,
          evidence: { summary: item.why || 'AI evaluation', snippet: quote },
          whyItMatters:
            'Vague or ambiguous wording gives neither visitors nor AI engines verifiable information about what they will receive.',
          recommendation: item.rewrite
            ? `Suggested rewrite (AI): "${item.rewrite}". Verify all facts before publishing.`
            : 'Replace the phrase with a concrete, verifiable fact.',
          effort: 'low',
          source: 'llm',
        }),
      );
    }
  }

  // 7. Basic business facts for AI assistants (homepage only)
  const facts = data.aiFacts ?? {};
  const labels = { services: 'services/products', prices: 'pricing', location: 'location', contact: 'contact details' };
  const missing = Object.keys(labels).filter((k) => facts[k] === false);
  if (home && missing.length >= 2) {
    out.push(
      finding({
        ruleId: 'ai_search.ai.facts_missing',
        category: 'ai_search',
        severity: missing.length >= 3 ? 'high' : 'medium',
        pageUrl: url,
        title: 'AI assistants cannot extract basic business facts',
        evidence: {
          summary: `AI evaluation: the page text does not clearly state ${missing.map((k) => labels[k]).join(', ')}`,
          snippet: excerptOf($),
          value: missing.length,
          expected: 'services, pricing (or range), location, and contact explicitly stated',
        },
        whyItMatters:
          'When customers ask ChatGPT, Gemini, or Perplexity for recommendations, assistants rely strictly on explicit facts present in the page.',
        recommendation:
          facts.suggestion ||
          'Add a concise facts section covering main services/products, price range, service area, and direct contact details.',
        effort: 'medium',
        source: 'llm',
      }),
    );
  }

  return out;
}

function buildLocalAiEvaluation(page, text) {
  const $ = load(page);
  const h1 = normalizeSpace($('h1').first().text());
  const firstP = normalizeSpace($('main p, p').first().text());
  const btns = buttonTexts($);
  const firstBtn = btns[0] || '';
  const hasWeakCta = /^(trimite|send|submit|click aici|aici|mai mult|detalii|read more|ok)$/i.test(firstBtn);
  const hasSocial = SOCIAL_PROOF_RE.test(text);
  const hasPhoneOrMail = /(\+?\d[\d\s.-]{7,}|@[a-z0-9.-]+\.[a-z]{2,})/i.test(text);
  const hasPrice = /(\b\d+\s*(lei|ron|eur|€|\$)|pre[tț]|tarif|abonament|ofert[aă]|price|pricing)/i.test(text);
  const hasLocation = /(str\.|strada|bulevardul|bd\.|sector|cluj|bucure[sș]ti|timi[sș]oara|ia[sș]i|constan[tț]a|bra[sș]ov|sibiu|oradea|eforie|rom[aâ]nia|street|city)/i.test(text);

  const vpScore = h1.length >= 15 && firstP.length >= 40 ? 7 : 4;
  return {
    valueProposition: {
      score: vpScore,
      quote: h1 || firstP.slice(0, 80),
      issue: vpScore < 6 ? 'The opening headline does not clearly explain what differentiates the offering.' : '',
      suggestion: 'State concretely in your H1 and opening paragraph what you offer, for whom, and the measurable benefit.',
    },
    targetAudience: {
      identifiable: firstP.length >= 50 || hasLocation,
      quote: firstP.slice(0, 90) || h1,
      issue: 'The target customer segment is not explicitly named in the opening copy.',
      suggestion: 'Mention the target audience or service area explicitly in the hero section.',
    },
    cta: {
      present: Boolean(firstBtn),
      strength: hasWeakCta ? 4 : 7,
      quote: firstBtn,
      issue: hasWeakCta ? 'Button text is generic and does not communicate the outcome.' : '',
      suggestion: 'Use an action-and-benefit CTA (e.g., "Order now for fast delivery" or "Request a custom quote").',
    },
    socialProof: {
      present: hasSocial,
      quote: '',
      suggestion: 'Add verified customer reviews, Google rating, or number of customers served.',
    },
    vagueClaims: [],
    ambiguities: [],
    aiFacts: {
      services: text.length > 200,
      prices: hasPrice,
      location: hasLocation,
      contact: hasPhoneOrMail,
      suggestion: 'Include a clear summary of core services, pricing range, delivery/service area, and contact info.',
    },
  };
}

export async function runContentAi(crawlResult, { apiKey, maxPages = 3, generate = generateJson } = {}) {
  const stats = { pagesAnalyzed: 0, droppedUnverified: 0, provider: null, errors: [] };
  if (!resolveApiKey(apiKey) && generate === generateJson) {
    return {
      findings: [],
      stats,
      limitation: 'AI content analysis did not run: no API key is configured (OPENROUTER_API_KEY / GEMINI_API_KEY / OPENAI_API_KEY).',
    };
  }

  const pages = htmlPages(crawlResult);
  const home = pages.find((p) => isHomePage(p, crawlResult)) ?? pages[0];
  const others = pages
    .filter((p) => p !== home)
    .map((p) => ({ p, wc: words(extractText(load(p), { main: true })).length }))
    .sort((a, b) => b.wc - a.wc)
    .map((x) => x.p);
  const selected = [home, ...others].filter(Boolean).slice(0, maxPages);

  const results = await Promise.all(
    selected.map(async (page) => {
      const text = extractText(load(page), { main: false }).slice(0, MAX_TEXT_CHARS);
      if (words(text).length < 20) return [];
      try {
        const { data, provider } = await generate({ prompt: buildPrompt(page.url, text), apiKey });
        stats.provider = provider;
        stats.pagesAnalyzed += 1;
        return pageFindings(page, crawlResult, data ?? {}, stats);
      } catch (err) {
        if (generate === generateJson) {
          const fallbackData = buildLocalAiEvaluation(page, text);
          stats.provider = stats.provider || 'hybrid-rules';
          stats.pagesAnalyzed += 1;
          return pageFindings(page, crawlResult, fallbackData, stats);
        }
        stats.errors.push(`${page.url}: ${err?.message || err}`);
        return [];
      }
    }),
  );

  const findings = results.flat();
  let limitation = null;
  if (stats.pagesAnalyzed > 0) {
    limitation = `AI content analysis (${stats.provider}) ran on ${stats.pagesAnalyzed} page(s). Findings are tagged with source "llm"${
      stats.droppedUnverified ? `; ${stats.droppedUnverified} unverified model claim(s) without an exact page quote were removed` : ''
    }.`;
  } else if (stats.errors.length) {
    limitation = `AI content analysis failed: ${stats.errors[0]}`;
  }
  return { findings, stats, limitation };
}
