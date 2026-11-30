// UX & Information Architecture rules: click depth, orphan pages,
// primary navigation (<nav>), homepage CTA, and vague link texts.
import { findHomePage, finding, fold, htmlPages, isHomePage, load, normalizeSpace, normalizeUrl, sameOrigin, snippetOf, truncate } from './utils.js';

export const MAX_RECOMMENDED_DEPTH = 3;
export const MAX_TOP_NAV_LINKS = 10;

const C = 'ux';

const VAGUE_LINK_TEXTS = new Set([
  'click aici',
  'apasati aici',
  'apasa aici',
  'aici',
  'mai mult',
  'mai multe',
  'vezi mai mult',
  'vezi mai multe',
  'citeste mai mult',
  'cititi mai mult',
  'afla mai mult',
  'afla mai multe',
  'detalii',
  'vezi detalii',
  'mai multe detalii',
  'click here',
  'here',
  'read more',
  'more',
  'learn more',
  'link',
]);

const CTA_PATTERNS = /\b(contact(?:eaza|ati)?|cere\s+(?:o\s+)?oferta|solicita\s+(?:o\s+)?oferta|oferta|programeaza|programare|rezerva|rezervare|cumpara|comanda|adauga\s+in\s+cos|inscrie-te|inregistreaza-te|incepe|testeaza|demo|suna\s+acum|suna-ne|scrie-ne|get\s+started|book\s+now|buy\s+now|contact\s+us|request\s+a\s+quote)\b/i;

function countTopLevelNavLinks($, navEl) {
  const $nav = $(navEl);
  const topLists = $nav.find('ul, ol').filter((_, ul) => $(ul).parentsUntil(navEl, 'ul, ol').length === 0);
  if (topLists.length > 0) {
    const items = topLists.first().children('li');
    if (items.length > 0) return items.length;
  }
  const topLinks = $nav.find('a[href]').filter((_, a) => $(a).parentsUntil(navEl, 'ul ul, ol ol, [role="menu"]').length === 0);
  return topLinks.length;
}

function hasClearCta($) {
  const candidates = $('a[href], button, input[type="submit"], input[type="button"], [role="button"]').toArray();
  for (const el of candidates) {
    const $el = $(el);
    if ($el.closest('footer, [role="contentinfo"]').length) continue;
    const raw = normalizeSpace($el.text() || $el.attr('value') || $el.attr('aria-label') || '');
    const folded = fold(raw);
    const href = ($el.attr('href') || '').trim();
    const cls = `${$el.attr('class') || ''} ${$el.parent().attr('class') || ''}`;
    if (/^(tel:|mailto:)/i.test(href)) return true;
    if (CTA_PATTERNS.test(folded)) return true;
    if (/\b(cta|btn-primary|button-primary|hero-btn)\b/i.test(cls) && folded.length >= 3) return true;
  }
  return false;
}

export function run(crawlResult) {
  const pages = htmlPages(crawlResult);
  const findings = [];
  if (!pages.length) return findings;

  const origin = crawlResult?.site?.origin || crawlResult?.site?.rootUrl || pages[0]?.url || '';

  // ---- 1. Deep pages (depth > 3)
  const deepPages = pages.filter((p) => Number.isFinite(Number(p.depth)) && Number(p.depth) > MAX_RECOMMENDED_DEPTH);
  for (const page of deepPages) {
    findings.push(finding({
      ruleId: 'ux.depth.too_deep',
      category: C,
      severity: page.depth >= 5 ? 'medium' : 'low',
      pageUrl: page.url,
      title: 'Page is buried too deep in site structure',
      evidence: {
        summary: `Page is ${page.depth} clicks away from the homepage`,
        value: page.depth,
        expected: `at most ${MAX_RECOMMENDED_DEPTH} clicks from the homepage`,
      },
      whyItMatters: 'Users and search engines struggle to discover pages buried more than 3 clicks deep.',
      recommendation: 'Link to this page from top-level categories, navigation, or pages closer to the homepage.',
      effort: 'medium',
    }));
  }

  // ---- 2. Orphan pages
  if (pages.length > 1) {
    const incomingCount = new Map();
    for (const p of pages) {
      const norm = normalizeUrl(p.url);
      if (norm) incomingCount.set(norm, 0);
    }

    for (const p of pages) {
      const fromNorm = normalizeUrl(p.url);
      const seenTargets = new Set();

      const rawLinks = Array.isArray(p.links) ? p.links.map((l) => l?.href) : [];
      const $ = load(p);
      $('a[href]').each((_, a) => rawLinks.push($(a).attr('href')));

      for (const href of rawLinks) {
        if (!href) continue;
        const targetNorm = normalizeUrl(href, p.url);
        if (!targetNorm || targetNorm === fromNorm) continue;
        if (origin && !sameOrigin(targetNorm, origin)) continue;
        if (seenTargets.has(targetNorm)) continue;
        seenTargets.add(targetNorm);
        if (incomingCount.has(targetNorm)) {
          incomingCount.set(targetNorm, incomingCount.get(targetNorm) + 1);
        }
      }
    }

    for (const p of pages) {
      if (isHomePage(p, crawlResult)) continue;
      const norm = normalizeUrl(p.url);
      if (norm && incomingCount.get(norm) === 0) {
        findings.push(finding({
          ruleId: 'ux.orphan.page',
          category: C,
          severity: 'medium',
          pageUrl: p.url,
          title: 'Orphan page (no internal links point to it)',
          evidence: {
            summary: `No analyzed page links internally to ${truncate(p.url, 120)}`,
            value: 0,
            expected: 'at least 1 internal link from another page',
          },
          whyItMatters: 'Orphan pages cannot be discovered through normal navigation and receive minimal SEO authority.',
          recommendation: 'Add the page to a relevant menu, category page, or contextual links from related pages.',
          effort: 'low',
        }));
      }
    }
  }

  // ---- 3. Primary <nav> and vague links
  const pagesWithoutNav = [];
  for (const page of pages) {
    const $ = load(page);
    const navs = $('nav, [role="navigation"]');
    if (navs.length === 0) {
      pagesWithoutNav.push(page.url);
    } else {
      const primaryNav = navs.first();
      const topCount = countTopLevelNavLinks($, primaryNav.get(0));
      if (topCount > MAX_TOP_NAV_LINKS) {
        findings.push(finding({
          ruleId: 'ux.nav.overloaded',
          category: C,
          severity: 'low',
          pageUrl: page.url,
          title: 'Primary menu has too many top-level items',
          evidence: {
            summary: `The <nav> menu contains ${topCount} top-level items`,
            snippet: snippetOf($, primaryNav.get(0), 250),
            value: topCount,
            expected: `5–${MAX_TOP_NAV_LINKS} primary items`,
          },
          whyItMatters: 'An overloaded menu slows decision-making (choice overload) and crowds mobile layouts.',
          recommendation: `Group secondary pages into submenus or move administrative links (Terms, Policies) to the footer, keeping at most ${MAX_TOP_NAV_LINKS} main categories.`,
          effort: 'medium',
        }));
      }
    }

    // ---- 5. Vague link texts
    const vagueEls = [];
    $('a[href]').each((_, el) => {
      const $el = $(el);
      const text = normalizeSpace($el.text());
      if (!text) return;
      const folded = fold(text).replace(/[.!?>»→›]+$/g, '').trim();
      if (VAGUE_LINK_TEXTS.has(folded)) {
        vagueEls.push({ el, text });
      }
    });

    if (vagueEls.length > 0) {
      const examples = [...new Set(vagueEls.slice(0, 4).map((v) => `"${v.text}"`))].join(', ');
      findings.push(finding({
        ruleId: 'ux.links.vague_text',
        category: C,
        severity: vagueEls.length >= 3 ? 'medium' : 'low',
        pageUrl: page.url,
        title: 'Links with vague anchor text ("click here", "read more", "details")',
        evidence: {
          summary: `${vagueEls.length} link(s) use generic labels (${examples})`,
          snippet: snippetOf($, vagueEls[0].el),
          value: vagueEls.length,
          expected: 'descriptive anchor text (e.g., "View consulting rates")',
        },
        whyItMatters: 'Visitors scanning the page cannot tell where a vague link leads without reading the surrounding paragraph, and search engines lose anchor context.',
        recommendation: 'Replace generic labels like "click here" or "details" with the concrete destination (e.g., "Download PDF guide", "View full menu").',
        effort: 'low',
      }));
    }
  }

  if (pagesWithoutNav.length > 0) {
    findings.push(finding({
      ruleId: 'ux.nav.missing',
      category: C,
      severity: 'medium',
      pageUrl: pagesWithoutNav.length === 1 ? pagesWithoutNav[0] : null,
      affectedPages: pagesWithoutNav,
      title: 'Missing navigation landmark (<nav>)',
      evidence: {
        summary: `${pagesWithoutNav.length} of ${pages.length} pages have no <nav> or role="navigation" element`,
        value: pagesWithoutNav.length,
        expected: 'a <nav> element containing the primary menu on every page',
      },
      whyItMatters: 'Without a clear <nav> landmark, visitors struggle to orient themselves and assistive technologies cannot locate site navigation.',
      recommendation: 'Wrap the main header navigation in a semantic <nav> element across all pages.',
      effort: 'medium',
    }));
  }

  // ---- 4. Missing clear CTA on homepage
  const home = findHomePage(crawlResult);
  if (home) {
    const $home = load(home);
    if (!hasClearCta($home)) {
      findings.push(finding({
        ruleId: 'ux.cta.missing_on_home',
        category: C,
        severity: 'high',
        pageUrl: home.url,
        title: 'Homepage is missing a clear call to action (CTA)',
        evidence: {
          summary: 'No clear CTA button or link (e.g., "Contact", "Request quote", "Order", clickable phone number) detected on the homepage',
          expected: 'a prominent button or link for the primary visitor action',
        },
        whyItMatters: 'When visitors cannot immediately see the next step (order, call, request a quote), conversion rates drop sharply.',
        recommendation: 'Add a visible primary CTA button with an action verb in the hero section and top header.',
        effort: 'low',
      }));
    }
  }

  return findings;
}
