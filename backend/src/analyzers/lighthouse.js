// Converts Lighthouse results into Findings conforming to shared/CONTRACTS.md
// and determines which static rules become redundant on the audited page.
import { finding, normalizeUrl, truncate } from './utils.js';

const CATEGORY_MAP = {
  performance: 'technical',
  'best-practices': 'technical',
  accessibility: 'accessibility',
  seo: 'seo',
};

const WHY = {
  performance:
    'Slow pages lose visitors before they see your offer—especially on mobile—and Google uses Core Web Vitals as ranking signals.',
  'best-practices':
    'Technical issues (console errors, insecure assets, deprecated APIs) reduce browser and search engine trust in your site.',
  accessibility:
    'Many visitors rely on screen readers or keyboard navigation. Inaccessible pages exclude potential customers and create compliance risks.',
  seo: 'Search engines (including AI-powered ones) depend on these signals to understand and properly index your page.',
};

const EQUIVALENT_RULES = {
  viewport: ['technical.viewport.missing'],
  'html-has-lang': ['technical.lang.missing', 'accessibility.html-has-lang'],
  'image-alt': ['seo.img.alt_missing', 'accessibility.image-alt'],
  'document-title': ['seo.title.missing'],
  'meta-description': ['seo.meta_description.missing'],
  'link-text': ['ux.links.vague_text'],
  'is-on-https': ['technical.https.missing', 'technical.https.page_http'],
  canonical: ['seo.canonical.missing', 'seo.canonical.multiple', 'seo.canonical.invalid'],
  'robots-txt': ['technical.robots.missing', 'technical.robots.blocks_all'],
  'is-crawlable': ['seo.noindex'],
};

function stripMarkdown(text) {
  return String(text ?? '')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function learnMoreUrl(text) {
  return /\((https?:[^)]+)\)/.exec(String(text ?? ''))?.[1] ?? null;
}

function severityFor(audit) {
  if (audit.score < 0.5 && audit.weight >= 5) return 'high';
  if (audit.score < 0.5 || audit.weight >= 3) return 'medium';
  return 'low';
}

export function lighthouseFindings(lh, crawlResult) {
  const findings = [];
  const redundantKeys = new Set();
  if (!lh?.available) return { findings, redundantKeys };

  const lhUrl = normalizeUrl(lh.url);
  const pages = crawlResult?.pages ?? [];
  const page =
    pages.find((p) => normalizeUrl(p.url) === lhUrl) ?? pages.find((p) => p.depth === 0) ?? pages[0];
  const pageUrl = page?.url ?? lh.url;
  const pageKey = normalizeUrl(pageUrl);

  for (const audit of lh.failedAudits ?? []) {
    const category = CATEGORY_MAP[audit.category];
    if (!category) continue;

    for (const ruleId of EQUIVALENT_RULES[audit.id] ?? []) redundantKeys.add(`${ruleId}|${pageKey}`);
    if (audit.category === 'accessibility') redundantKeys.add(`accessibility.${audit.id}|${pageKey}`);

    const scorePct = Math.round(audit.score * 100);
    const docs = learnMoreUrl(audit.description);
    findings.push(
      finding({
        ruleId: `lighthouse.${audit.id}`,
        category,
        severity: severityFor(audit),
        title: audit.title,
        pageUrl,
        evidence: {
          summary: `Lighthouse (${lh.formFactor}): audit "${audit.id}" scored ${scorePct}/100${
            audit.displayValue ? ` – ${audit.displayValue}` : ''
          }`,
          snippet: audit.snippet ? truncate(audit.snippet, 300) : undefined,
          value: audit.numericValue != null ? Math.round(audit.numericValue * 100) / 100 : scorePct,
          expected: 'score ≥ 90/100',
        },
        whyItMatters: WHY[audit.category],
        recommendation: `${stripMarkdown(audit.description)}${docs ? ` Details: ${docs}` : ''}`,
        effort: audit.category === 'performance' ? 'medium' : 'low',
        source: 'lighthouse',
      }),
    );
  }

  return { findings, redundantKeys };
}
