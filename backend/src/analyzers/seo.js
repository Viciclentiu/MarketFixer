// On-page SEO rules: title, meta description, h1, heading hierarchy, canonical, noindex, alt, Open Graph.
import { finding, htmlPages, load, normalizeSpace, normalizeUrl, sameOrigin, snippetOf, truncate, isHomePage } from './utils.js';

export const TITLE_MIN = 30;
export const TITLE_MAX = 60;
export const DESC_MIN = 70;
export const DESC_MAX = 160;

const C = 'seo';

export function run(crawlResult) {
  const pages = htmlPages(crawlResult);
  const findings = [];
  const titles = new Map();
  const descs = new Map();
  const ogMissing = { 'og:title': [], 'og:description': [], 'og:image': [] };
  const crawledStatus = new Map(
    (crawlResult?.pages ?? []).map((p) => [normalizeUrl(p.url), p.status]),
  );
  const broken = new Set((crawlResult?.site?.brokenLinks ?? []).map((b) => normalizeUrl(b.url)));

  for (const page of pages) {
    const $ = load(page);
    const url = page.url;

    // ---- Title
    const titleEls = $('head title').length ? $('head title') : $('title');
    const title = normalizeSpace(titleEls.first().text());
    if (!title) {
      findings.push(finding({
        ruleId: 'seo.title.missing', category: C, severity: 'high', pageUrl: url,
        title: 'Page is missing a <title> tag',
        evidence: { summary: titleEls.length ? 'The <title> element exists but is empty' : 'No <title> element found in <head>', snippet: titleEls.length ? snippetOf($, titleEls.get(0)) : undefined, expected: `${TITLE_MIN}–${TITLE_MAX} characters` },
        whyItMatters: 'The title is the primary headline shown in Google search results and browser tabs. Without it, search engines auto-generate one, usually poorly.',
        recommendation: `Add a unique <title> of ${TITLE_MIN}–${TITLE_MAX} characters describing the page with its primary keyword (e.g., "Service – City | Brand Name").`,
        effort: 'low',
      }));
    } else {
      const len = [...title].length;
      if (len < TITLE_MIN) {
        findings.push(finding({
          ruleId: 'seo.title.too_short', category: C, severity: 'medium', pageUrl: url,
          title: 'Page title is too short',
          evidence: { summary: `Title has ${len} characters`, snippet: title, value: len, expected: `${TITLE_MIN}–${TITLE_MAX} characters` },
          whyItMatters: 'A very short title fails to tell users and search engines what the page is about and wastes valuable search result space.',
          recommendation: 'Expand the title with the main service/product, location (if relevant), and brand name.',
          effort: 'low',
        }));
      } else if (len > TITLE_MAX) {
        findings.push(finding({
          ruleId: 'seo.title.too_long', category: C, severity: 'medium', pageUrl: url,
          title: 'Page title is too long',
          evidence: { summary: `Title has ${len} characters and will be truncated in Google`, snippet: title, value: len, expected: `${TITLE_MIN}–${TITLE_MAX} characters` },
          whyItMatters: 'Google displays roughly 60 characters. Anything beyond that gets cut off, hiding key information at the end.',
          recommendation: `Shorten the title to at most ${TITLE_MAX} characters and place important keywords near the beginning.`,
          effort: 'low',
        }));
      }
      const key = title.toLowerCase();
      if (!titles.has(key)) titles.set(key, { text: title, pages: [] });
      titles.get(key).pages.push(url);
    }

    // ---- Meta description
    const descEl = $('meta[name="description" i]').first();
    const desc = normalizeSpace(descEl.attr('content'));
    if (!desc) {
      findings.push(finding({
        ruleId: 'seo.meta_description.missing', category: C, severity: 'medium', pageUrl: url,
        title: 'Missing meta description',
        evidence: { summary: descEl.length ? 'Meta description exists but is empty' : 'No <meta name="description"> found', snippet: descEl.length ? snippetOf($, descEl.get(0)) : undefined, expected: `${DESC_MIN}–${DESC_MAX} characters` },
        whyItMatters: 'The meta description often appears beneath the title in search results and directly influences click-through rate.',
        recommendation: `Write a unique description of ${DESC_MIN}–${DESC_MAX} characters summarizing the page's value with a clear call to action.`,
        effort: 'low',
      }));
    } else {
      const len = [...desc].length;
      if (len < DESC_MIN || len > DESC_MAX) {
        const short = len < DESC_MIN;
        findings.push(finding({
          ruleId: short ? 'seo.meta_description.too_short' : 'seo.meta_description.too_long', category: C, severity: 'low', pageUrl: url,
          title: short ? 'Meta description is too short' : 'Meta description is too long',
          evidence: { summary: `Description has ${len} characters`, snippet: desc, value: len, expected: `${DESC_MIN}–${DESC_MAX} characters` },
          whyItMatters: short
            ? 'A very short description is rarely compelling and Google may replace it with a random page excerpt.'
            : 'Text beyond ~160 characters is truncated in search results, cutting off your message.',
          recommendation: `Rewrite the description to ${DESC_MIN}–${DESC_MAX} characters with the main benefit upfront.`,
          effort: 'low',
        }));
      }
      const key = desc.toLowerCase();
      if (!descs.has(key)) descs.set(key, { text: desc, pages: [] });
      descs.get(key).pages.push(url);
    }

    // ---- H1
    const h1s = $('h1');
    if (h1s.length === 0) {
      findings.push(finding({
        ruleId: 'seo.h1.missing', category: C, severity: 'medium', pageUrl: url,
        title: 'Page is missing a main heading (H1)',
        evidence: { summary: 'No <h1> element found on the page', value: 0, expected: 'exactly 1 <h1> element' },
        whyItMatters: 'The H1 tells both visitors and search engines the primary topic of the page.',
        recommendation: 'Add a single visible <h1> near the top of the content clearly describing the page.',
        effort: 'low',
      }));
    } else if (h1s.length > 1) {
      const texts = h1s.toArray().map((el) => `<h1>${truncate($(el).text(), 60)}</h1>`).slice(0, 4).join(' ');
      findings.push(finding({
        ruleId: 'seo.h1.multiple', category: C, severity: 'low', pageUrl: url,
        title: 'Page has multiple H1 headings',
        evidence: { summary: `Page contains ${h1s.length} <h1> elements`, snippet: texts, value: h1s.length, expected: 'exactly 1 <h1> element' },
        whyItMatters: 'Multiple H1 tags dilute the main topic and make page structure harder to parse.',
        recommendation: 'Keep a single <h1> for the primary headline and convert secondary ones to <h2>.',
        effort: 'low',
      }));
    }

    // ---- Heading hierarchy
    const headings = $('h1,h2,h3,h4,h5,h6').toArray();
    let prev = 0;
    const skips = [];
    for (const el of headings) {
      const level = Number((el.tagName || el.name).slice(1));
      if (prev > 0 && level > prev + 1) skips.push({ from: prev, to: level, el });
      prev = level;
    }
    if (skips.length) {
      const first = skips[0];
      findings.push(finding({
        ruleId: 'seo.headings.skipped_level', category: C, severity: 'low', pageUrl: url,
        title: 'Heading hierarchy skips levels',
        evidence: {
          summary: `${skips.length} skipped heading level(s); first: h${first.from} → h${first.to}`,
          snippet: snippetOf($, first.el, 200),
          value: skips.length,
          expected: 'consecutive heading levels (h1 → h2 → h3)',
        },
        whyItMatters: 'A logical heading outline helps search engines and screen readers understand how content is organized.',
        recommendation: `Use consecutive heading levels: follow h${first.from} with h${first.from + 1}. Control visual size with CSS, not heading tags.`,
        effort: 'low',
      }));
    }

    // ---- Canonical
    const canonEls = $('link[rel~="canonical" i]');
    if (canonEls.length === 0) {
      findings.push(finding({
        ruleId: 'seo.canonical.missing', category: C, severity: 'low', pageUrl: url,
        title: 'Missing canonical URL',
        evidence: { summary: 'No <link rel="canonical"> found on the page', expected: `<link rel="canonical" href="${truncate(url, 120)}">` },
        whyItMatters: 'Without a canonical tag, URL variants (query parameters, with/without www) can compete against each other in Google.',
        recommendation: 'Add a <link rel="canonical"> in <head> pointing to the preferred absolute URL of the page.',
        effort: 'low',
      }));
    } else if (canonEls.length > 1) {
      findings.push(finding({
        ruleId: 'seo.canonical.multiple', category: C, severity: 'medium', pageUrl: url,
        title: 'Page has multiple canonical URLs',
        evidence: { summary: `Page contains ${canonEls.length} rel="canonical" elements`, snippet: canonEls.toArray().map((el) => snippetOf($, el, 140)).join(' '), value: canonEls.length, expected: 'a single canonical link' },
        whyItMatters: 'When multiple canonical tags are present, Google ignores all of them.',
        recommendation: 'Keep only one <link rel="canonical"> (check if both your theme and an SEO plugin output it).',
        effort: 'low',
      }));
    } else {
      const href = normalizeSpace(canonEls.first().attr('href'));
      const snippet = snippetOf($, canonEls.get(0));
      const abs = href ? normalizeUrl(href, url) : null;
      let problem = null;
      if (!abs) problem = { detail: 'invalid', summary: 'Canonical href attribute is missing or not a valid URL' };
      else if (!sameOrigin(abs, url)) problem = { detail: 'cross_domain', summary: `Canonical points to a different domain: ${truncate(abs, 120)}` };
      else if (broken.has(abs) || (crawledStatus.has(abs) && crawledStatus.get(abs) >= 400)) {
        problem = { detail: 'broken', summary: `Canonical points to an error page: ${truncate(abs, 120)}` };
      } else if (abs.startsWith('http:') && url.startsWith('https:')) {
        problem = { detail: 'http', summary: 'Canonical points to the HTTP version of an HTTPS page' };
      }
      if (problem) {
        findings.push(finding({
          ruleId: 'seo.canonical.invalid', category: C, severity: problem.detail === 'broken' ? 'high' : 'medium', pageUrl: url, detail: problem.detail,
          title: 'Invalid canonical URL',
          evidence: { summary: problem.summary, snippet, value: href || '(empty)', expected: 'absolute same-domain HTTPS URL returning 200' },
          whyItMatters: 'An incorrect canonical tells Google to index a different page, which can remove the current page from search results.',
          recommendation: 'Fix the canonical href to point to the valid HTTPS URL of this page.',
          effort: 'low',
        }));
      }
    }

    // ---- Noindex
    const robotsMeta = $('meta[name="robots" i], meta[name="googlebot" i]').toArray().find((el) => /noindex|none/i.test($(el).attr('content') || ''));
    const headerKey = Object.keys(page.headers || {}).find((k) => k.toLowerCase() === 'x-robots-tag');
    const headerVal = headerKey ? String(page.headers[headerKey]) : '';
    if (robotsMeta || /noindex|none/i.test(headerVal)) {
      const home = isHomePage(page, crawlResult);
      findings.push(finding({
        ruleId: 'seo.noindex', category: C, severity: home ? 'critical' : 'high', pageUrl: url,
        title: home ? 'Homepage is blocked from indexing (noindex)' : 'Page is blocked from indexing (noindex)',
        evidence: {
          summary: robotsMeta ? 'Meta robots contains "noindex"' : `X-Robots-Tag header contains "${truncate(headerVal, 60)}"`,
          snippet: robotsMeta ? snippetOf($, robotsMeta) : `X-Robots-Tag: ${headerVal}`,
        },
        whyItMatters: 'Pages marked noindex cannot appear in Google Search at all, costing all organic traffic to them.',
        recommendation: 'If this page should appear in search, remove "noindex" from meta robots / X-Robots-Tag (check CMS visibility settings).',
        effort: 'low',
      }));
    }

    // ---- Missing alt on images
    const noAlt = $('img').toArray().filter((el) => {
      const $el = $(el);
      if ($el.attr('alt') !== undefined) return false;
      if (/^(presentation|none)$/i.test($el.attr('role') || '')) return false;
      if ($el.attr('aria-hidden') === 'true') return false;
      return true;
    });
    if (noAlt.length) {
      const total = $('img').length;
      findings.push(finding({
        ruleId: 'seo.img.alt_missing', category: C, severity: noAlt.length >= 5 ? 'medium' : 'low', pageUrl: url,
        title: 'Images missing alternative text (alt)',
        evidence: { summary: `${noAlt.length} of ${total} images lack an alt attribute`, snippet: snippetOf($, noAlt[0]), value: noAlt.length, expected: 'descriptive alt on meaningful images; alt="" on decorative ones' },
        whyItMatters: 'Google relies on alt text to understand images (including in Google Images), and blind visitors depend on it.',
        recommendation: 'Add descriptive alt text explaining each informative image in context, and alt="" on purely decorative images.',
        effort: noAlt.length > 15 ? 'medium' : 'low',
      }));
    }

    // ---- Open Graph
    for (const prop of Object.keys(ogMissing)) {
      const v = $(`meta[property="${prop}"]`).attr('content');
      if (!normalizeSpace(v)) ogMissing[prop].push(url);
    }
  }

  // ---- Duplicates
  for (const { text, pages: dupPages } of titles.values()) {
    if (dupPages.length < 2) continue;
    findings.push(finding({
      ruleId: 'seo.title.duplicate', category: C, severity: 'medium', pageUrl: null, detail: text.toLowerCase().slice(0, 80), affectedPages: dupPages,
      title: 'Duplicate page title across multiple pages',
      evidence: { summary: `${dupPages.length} pages share the exact same title`, snippet: text, value: dupPages.length, expected: 'a unique title on every page' },
      whyItMatters: 'Identical titles cause pages to compete with each other and make it harder for users to pick the right result in Google.',
      recommendation: 'Write a unique title for each page reflecting its specific content.',
      effort: dupPages.length > 5 ? 'medium' : 'low',
    }));
  }
  for (const { text, pages: dupPages } of descs.values()) {
    if (dupPages.length < 2) continue;
    findings.push(finding({
      ruleId: 'seo.meta_description.duplicate', category: C, severity: 'low', pageUrl: null, detail: text.toLowerCase().slice(0, 80), affectedPages: dupPages,
      title: 'Duplicate meta description across multiple pages',
      evidence: { summary: `${dupPages.length} pages share the exact same description`, snippet: text, value: dupPages.length, expected: 'a unique description on every page' },
      whyItMatters: 'Duplicate descriptions do not help users distinguish between pages, and Google tends to ignore them.',
      recommendation: 'Write a unique meta description tailored to each page.',
      effort: dupPages.length > 5 ? 'medium' : 'low',
    }));
  }

  for (const [prop, missing] of Object.entries(ogMissing)) {
    if (!missing.length) continue;
    findings.push(finding({
      ruleId: 'seo.opengraph.missing', category: C, severity: 'low', pageUrl: null, detail: prop, affectedPages: missing,
      title: `Missing Open Graph tag ${prop}`,
      evidence: { summary: `${missing.length} of ${pages.length} pages lack <meta property="${prop}">`, value: missing.length, expected: `<meta property="${prop}" content="…">` },
      whyItMatters: 'Open Graph tags control how your links preview when shared on Facebook, LinkedIn, or WhatsApp.',
      recommendation: `Add <meta property="${prop}"> to every page (most SEO plugins generate it automatically)${prop === 'og:image' ? ', using an image of at least 1200×630 px' : ''}.`,
      effort: 'low',
    }));
  }

  return findings;
}
