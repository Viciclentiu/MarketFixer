// Technical rules: robots.txt, sitemap, broken links, status codes, redirects,
// viewport, lang, speed, HTML weight, HTTPS, and mixed content.
import { finding, htmlPages, load, normalizeUrl, sameOrigin, snippetOf, truncate } from './utils.js';

export const SLOW_MS = 3000;
export const VERY_SLOW_MS = 6000;
export const HEAVY_BYTES = 500 * 1024;
export const VERY_HEAVY_BYTES = 1.5 * 1024 * 1024;

const C = 'technical';

function kb(bytes) {
  return `${Math.round(bytes / 1024)} KB`;
}

/** Checks whether robots.txt blocks the entire site for User-agent: *. */
export function robotsBlocksAll(robotsTxt) {
  if (!robotsTxt) return false;
  let inStar = false;
  let groupHasRules = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [k, ...rest] = line.split(':');
    const key = k.trim().toLowerCase();
    const val = rest.join(':').trim();
    if (key === 'user-agent') {
      if (groupHasRules) { inStar = false; groupHasRules = false; }
      if (val === '*') inStar = true;
    } else {
      groupHasRules = true;
      if (inStar && key === 'disallow' && val === '/') return true;
    }
  }
  return false;
}

export function run(crawlResult) {
  const site = crawlResult?.site ?? {};
  const allPages = crawlResult?.pages ?? [];
  const pages = htmlPages(crawlResult);
  const findings = [];
  const origin = site.origin || site.rootUrl || allPages[0]?.url || '';

  // ---- robots.txt
  if (site.robotsTxt == null) {
    findings.push(finding({
      ruleId: 'technical.robots.missing', category: C, severity: 'medium',
      title: 'Missing robots.txt file',
      evidence: { summary: `Could not find ${truncate(origin, 80)}/robots.txt`, expected: 'robots.txt file at the domain root' },
      whyItMatters: 'robots.txt tells search engines what they can crawl and where your sitemap lives. Its absence triggers warnings in Google Search Console.',
      recommendation: 'Create a robots.txt file at the site root containing at least "User-agent: *", "Allow: /", and "Sitemap: <sitemap URL>".',
      effort: 'low',
    }));
  } else if (robotsBlocksAll(site.robotsTxt)) {
    findings.push(finding({
      ruleId: 'technical.robots.blocks_all', category: C, severity: 'critical',
      title: 'robots.txt blocks the entire website',
      evidence: { summary: 'robots.txt contains "Disallow: /" for User-agent: *', snippet: truncate(site.robotsTxt, 300) },
      whyItMatters: 'With this rule active, Google cannot crawl any page and the website gradually drops out of search results.',
      recommendation: 'Remove "Disallow: /" from the "User-agent: *" block (often left over from staging environments).',
      effort: 'low',
    }));
  }

  // ---- sitemap
  if (!site.sitemapFound) {
    findings.push(finding({
      ruleId: 'technical.sitemap.missing', category: C, severity: 'medium',
      title: 'Missing XML sitemap',
      evidence: { summary: 'No sitemap.xml found (neither at the standard path nor declared in robots.txt)', expected: '/sitemap.xml listing all indexable pages' },
      whyItMatters: 'An XML sitemap helps search engines discover pages quickly, especially new or weakly interlinked ones.',
      recommendation: 'Generate a sitemap.xml (via CMS or SEO plugin), reference it in robots.txt, and submit it in Google Search Console.',
      effort: 'low',
    }));
  } else if (site.robotsTxt && !/^\s*sitemap\s*:/im.test(site.robotsTxt)) {
    findings.push(finding({
      ruleId: 'technical.sitemap.not_in_robots', category: C, severity: 'low',
      title: 'Sitemap is not declared in robots.txt',
      evidence: { summary: 'robots.txt contains no "Sitemap:" directive', snippet: truncate(site.robotsTxt, 200) },
      whyItMatters: 'Declaring the sitemap in robots.txt makes it automatically discoverable to every search engine.',
      recommendation: 'Add "Sitemap: https://your-domain/sitemap.xml" to robots.txt.',
      effort: 'low',
    }));
  }

  // ---- Broken links
  const brokenByUrl = new Map();
  for (const b of site.brokenLinks ?? []) {
    if (!b?.url) continue;
    if (!brokenByUrl.has(b.url)) brokenByUrl.set(b.url, { ...b, foundOnAll: [] });
    if (b.foundOn) brokenByUrl.get(b.url).foundOnAll.push(b.foundOn);
  }
  for (const [url, b] of brokenByUrl) {
    const internal = origin ? sameOrigin(url, origin) : true;
    const statusTxt = b.status ? `status ${b.status}` : `error: ${b.error || 'no response'}`;
    findings.push(finding({
      ruleId: 'technical.links.broken', category: C, severity: internal ? 'high' : 'medium',
      pageUrl: b.foundOnAll[0] ?? null, detail: url, affectedPages: b.foundOnAll,
      title: internal ? 'Broken internal link' : 'Broken external link',
      evidence: { summary: `Link to ${truncate(url, 150)} returned ${statusTxt} (found on ${b.foundOnAll.length || 1} page(s))`, snippet: url, value: b.status ?? (b.error || 'no response') },
      whyItMatters: 'Broken links frustrate visitors, waste crawl budget, and signal poor site maintenance.',
      recommendation: internal
        ? 'Fix the link to point to an existing page or add a 301 redirect from the old URL.'
        : 'Update or remove the external link that no longer works.',
      effort: 'low',
    }));
  }

  // ---- 4xx / 5xx status codes
  for (const p of allPages) {
    const s = Number(p.status);
    if (!(s >= 400)) continue;
    const is5 = s >= 500;
    findings.push(finding({
      ruleId: is5 ? 'technical.status.5xx' : 'technical.status.4xx', category: C, severity: is5 ? 'critical' : 'high', pageUrl: p.url,
      title: is5 ? 'Page returns a server error (5xx)' : 'Page returns a client error (4xx)',
      evidence: { summary: `HTTP ${s} response for ${truncate(p.url, 150)}`, value: s, expected: '200' },
      whyItMatters: is5
        ? 'Server errors make the page inaccessible to visitors and Google. If persistent, the page is deindexed.'
        : 'Non-existent pages linked internally create dead ends for visitors and send negative SEO signals.',
      recommendation: is5
        ? 'Inspect server logs for this URL and fix the underlying error (broken plugin, memory limit, or database issue).'
        : 'Restore the page or add a 301 redirect to the closest valid page and update internal links.',
      effort: is5 ? 'medium' : 'low',
    }));
  }

  // ---- Redirect chains
  for (const p of allPages) {
    const chain = Array.isArray(p.redirectChain) ? p.redirectChain : [];
    const finalN = normalizeUrl(p.url);
    const hops = [...new Set(chain.map((u) => normalizeUrl(u) ?? u))].filter((u) => u && u !== finalN);
    if (hops.length < 2) continue;
    const path = [...hops, finalN].map((u) => truncate(u, 80)).join(' → ');
    findings.push(finding({
      ruleId: 'technical.redirect.chain', category: C, severity: hops.length >= 3 ? 'high' : 'medium', pageUrl: p.url,
      title: 'Redirect chain detected',
      evidence: { summary: `Page is reached after ${hops.length} consecutive redirects`, snippet: path, value: hops.length, expected: 'at most 1 redirect' },
      whyItMatters: 'Each extra redirect adds latency and can cause search engines to stop following the link.',
      recommendation: `Redirect (301) the original URL directly to ${truncate(p.url, 120)} and update internal links to the final URL.`,
      effort: 'low',
    }));
  }

  // ---- Site-level HTTPS
  const rootIsHttp = /^http:/i.test(site.rootUrl || origin || '');
  if (rootIsHttp) {
    findings.push(finding({
      ruleId: 'technical.https.missing', category: C, severity: 'critical',
      title: 'Website does not use HTTPS',
      evidence: { summary: `Site is served over HTTP: ${truncate(site.rootUrl || origin, 120)}`, value: site.rootUrl || origin, expected: 'https://' },
      whyItMatters: 'Browsers flag HTTP sites as "Not Secure", driving visitors away; HTTPS is also a Google ranking signal.',
      recommendation: 'Install an SSL certificate (free via Let’s Encrypt or your hosting panel) and permanently redirect (301) all HTTP traffic to HTTPS.',
      effort: 'medium',
    }));
  }

  for (const page of pages) {
    const $ = load(page);
    const url = page.url;

    if (!rootIsHttp && /^http:/i.test(url)) {
      findings.push(finding({
        ruleId: 'technical.https.page_http', category: C, severity: 'high', pageUrl: url,
        title: 'Page served over HTTP',
        evidence: { summary: `Page is accessible over HTTP: ${truncate(url, 150)}`, value: url, expected: 'https://' },
        whyItMatters: 'HTTP pages are marked "Not Secure" by browsers and can be intercepted.',
        recommendation: 'Redirect (301) this page to its HTTPS version and update internal links.',
        effort: 'low',
      }));
    }

    // Viewport
    const vp = $('meta[name="viewport" i]').first();
    if (!vp.length || !/width\s*=/i.test(vp.attr('content') || '')) {
      findings.push(finding({
        ruleId: 'technical.viewport.missing', category: C, severity: 'high', pageUrl: url,
        title: 'Missing meta viewport (not mobile-friendly)',
        evidence: { summary: vp.length ? 'Meta viewport exists but does not define width' : 'No <meta name="viewport"> found', snippet: vp.length ? snippetOf($, vp.get(0)) : undefined, expected: '<meta name="viewport" content="width=device-width, initial-scale=1">' },
        whyItMatters: 'Without a viewport tag, mobile browsers render a shrunken desktop page. Google uses mobile-first indexing.',
        recommendation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head>.',
        effort: 'low',
      }));
    }

    // Lang
    const lang = ($('html').attr('lang') || '').trim();
    if (!lang) {
      findings.push(finding({
        ruleId: 'technical.lang.missing', category: C, severity: 'medium', pageUrl: url,
        title: 'Page language is not declared',
        evidence: { summary: 'The <html> element has no lang attribute', snippet: truncate(page.html.match(/<html[^>]*>/i)?.[0] ?? '(no explicit <html> tag)', 120), expected: '<html lang="en">' },
        whyItMatters: 'The lang attribute helps screen readers pronounce text accurately and search engines target the right audience.',
        recommendation: 'Add the appropriate lang attribute (e.g., lang="en" or lang="ro") on the <html> element.',
        effort: 'low',
      }));
    }

    // Mixed content
    if (/^https:/i.test(url)) {
      const active = [];
      const passive = [];
      $('script[src], link[rel~="stylesheet" i][href], iframe[src], object[data], embed[src]').each((_, el) => {
        const v = $(el).attr('src') || $(el).attr('href') || $(el).attr('data') || '';
        if (/^http:\/\//i.test(v.trim())) active.push(el);
      });
      $('img[src], audio[src], video[src], source[src], img[srcset], source[srcset]').each((_, el) => {
        const v = `${$(el).attr('src') || ''} ${$(el).attr('srcset') || ''}`;
        if (/(^|\s|,)http:\/\//i.test(v)) passive.push(el);
      });
      if (active.length || passive.length) {
        const first = active[0] ?? passive[0];
        findings.push(finding({
          ruleId: 'technical.mixed_content', category: C, severity: active.length ? 'high' : 'medium', pageUrl: url,
          title: 'Mixed content (HTTP resources on an HTTPS page)',
          evidence: { summary: `${active.length} active resource(s) (script/CSS/iframe) and ${passive.length} passive resource(s) (images/media) load over HTTP`, snippet: snippetOf($, first), value: active.length + passive.length, expected: 'all resources loaded over https://' },
          whyItMatters: active.length
            ? 'Browsers block active HTTP scripts and stylesheets, breaking layout or functionality and removing the security padlock.'
            : 'HTTP assets degrade browser security indicators and may be blocked.',
          recommendation: 'Update resource URLs to https:// (or relative URLs) and ensure third-party hosts support HTTPS.',
          effort: 'low',
        }));
      }
    }
  }

  // ---- Speed and HTML weight
  for (const page of pages) {
    const ms = Number(page.loadMs);
    if (Number.isFinite(ms) && ms > SLOW_MS) {
      const very = ms > VERY_SLOW_MS;
      findings.push(finding({
        ruleId: 'technical.page.slow', category: C, severity: very ? 'high' : 'medium', pageUrl: page.url,
        title: 'Page loads slowly',
        evidence: { summary: `HTML document received in ${(ms / 1000).toFixed(1)} s`, value: Math.round(ms), expected: `under ${SLOW_MS / 1000} s` },
        whyItMatters: 'Visitors abandon slow pages, especially on mobile, and speed impacts Google rankings (Core Web Vitals).',
        recommendation: 'Enable page caching / CDN, optimize server response time, and review hosting performance.',
        effort: 'medium',
      }));
    }
    const size = Number(page.sizeBytes);
    if (Number.isFinite(size) && size > HEAVY_BYTES) {
      const very = size > VERY_HEAVY_BYTES;
      findings.push(finding({
        ruleId: 'technical.page.heavy', category: C, severity: very ? 'high' : 'medium', pageUrl: page.url,
        title: 'HTML document is very large',
        evidence: { summary: `Page HTML size is ${kb(size)}`, value: size, expected: `under ${kb(HEAVY_BYTES)}` },
        whyItMatters: 'Oversized HTML slows downloading and parsing on mobile devices and slower networks.',
        recommendation: 'Remove bulky inline CSS/JS, base64-embedded images, and redundant page-builder markup.',
        effort: 'medium',
      }));
    }
  }

  return findings;
}
