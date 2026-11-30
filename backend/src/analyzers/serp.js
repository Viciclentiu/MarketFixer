// SerpApi integration (Google Search + People Also Ask) for search visibility and content gaps.
import { finding, findHomePage, load, normalizeSpace, truncate } from './utils.js';

export async function runSerpAnalysis(crawlResult, { serpApiKey } = {}) {
  const key = String(serpApiKey || process.env.SERPAPI_KEY || '').trim();
  if (!key) {
    return { findings: [], serpData: null, limitation: null };
  }

  const home = findHomePage(crawlResult);
  if (!home) return { findings: [], serpData: null, limitation: null };

  const $ = load(home);
  const url = home.url;
  const hostname = new URL(url).hostname.replace(/^www\./, '');
  const titleText = normalizeSpace($('head title').first().text());
  const h1Text = normalizeSpace($('h1').first().text());
  const query = h1Text || titleText || hostname;

  try {
    const endpoint = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(
      query,
    )}&hl=ro&gl=ro&api_key=${encodeURIComponent(key)}`;

    const res = await fetch(endpoint, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) {
      return {
        findings: [],
        serpData: null,
        limitation: `SerpApi responded with HTTP status ${res.status}.`,
      };
    }

    const data = await res.json();
    const organic = Array.isArray(data.organic_results) ? data.organic_results : [];
    const relatedQuestions = Array.isArray(data.related_questions)
      ? data.related_questions.map((q) => q.question).filter(Boolean)
      : [];

    const ownResult = organic.find((r) => {
      try {
        return new URL(r.link).hostname.replace(/^www\./, '') === hostname;
      } catch {
        return false;
      }
    });

    const findings = [];

    if (!ownResult) {
      const topCompetitors = organic
        .slice(0, 3)
        .map((r) => `${r.title} (${r.link})`)
        .join('; ');
      findings.push(
        finding({
          ruleId: 'seo.serp.not_in_top_results',
          category: 'seo',
          severity: 'high',
          pageUrl: url,
          title: 'Website does not appear in top Google results for its main topic',
          evidence: {
            summary: `In Google Search for "${truncate(query, 80)}" (via SerpApi), domain ${hostname} does not appear in the top ${organic.length || 10} organic results.`,
            snippet: topCompetitors ? `Current top results: ${truncate(topCompetitors, 260)}` : undefined,
            value: 0,
            expected: 'presence in Top 10 Google results for the main topic',
          },
          whyItMatters:
            'When prospective customers search Google for your core offering and only reach competitors, you lose high-intent organic traffic.',
          recommendation:
            'Align <title> and <h1> with the exact phrases customers search for and answer Google "People Also Ask" questions on the page.',
          effort: 'medium',
          source: 'rule',
        }),
      );
    }

    if (relatedQuestions.length > 0) {
      const pageTextLower = $.text().toLowerCase();
      const unanswered = relatedQuestions.filter(
        (q) => !pageTextLower.includes(q.toLowerCase().slice(0, 20)),
      );
      if (unanswered.length > 0) {
        findings.push(
          finding({
            ruleId: 'content.serp.missing_paa_questions',
            category: 'content',
            severity: 'medium',
            pageUrl: url,
            title: 'Content does not answer real Google "People Also Ask" questions',
            evidence: {
              summary: `SerpApi identified ${unanswered.length} frequent Google question(s) for "${truncate(query, 60)}" not answered on the page`,
              snippet: truncate(unanswered.slice(0, 4).join(' | '), 280),
              value: unanswered.length,
              expected: 'an FAQ section directly answering Google questions',
            },
            whyItMatters:
              'Direct answers to "People Also Ask" questions boost eligibility for Google AI Overviews and ChatGPT/Perplexity citations.',
            recommendation: `Add an FAQ section with concise (40–60 word) answers to these questions: ${unanswered
              .slice(0, 3)
              .map((q) => `"${q}"`)
              .join(', ')}.`,
            effort: 'low',
            source: 'rule',
          }),
        );
      }
    }

    return {
      findings,
      serpData: {
        query,
        inTop10: Boolean(ownResult),
        position: ownResult?.position ?? null,
        relatedQuestions: relatedQuestions.slice(0, 5),
      },
      limitation: `SerpApi checked Google Search presence for query "${truncate(query, 60)}".`,
    };
  } catch (err) {
    return {
      findings: [],
      serpData: null,
      limitation: `SerpApi check could not be completed: ${err?.message || err}`,
    };
  }
}
