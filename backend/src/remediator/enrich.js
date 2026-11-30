// Îmbogățirea datelor extrase din pagină înainte de proiectarea AI:
// meniul principal separat de linkurile legale/secundare, imaginile de fundal din CSS,
// alegerea imaginii pentru hero, candidații pentru citirea textului din imagini (OCR)
// și faptele esențiale (ofertă, telefoane, program, livrare) derivate din sursă.
import { assertPublicUrl } from '../crawler/index.js';

const stripEmojis = (value) =>
  String(value ?? '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}★☆✦✧✓✔✕✖]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

const LEGAL = /(cookie|gdpr|confiden|prelucr|termen|condi[tț]ii|politic|privacy|anpc|\bsal\b|\bsol\b|litigii|date personale|protec[tț]ia datelor)/i;
const AGENCY = /(web ?design|realizat de|creat de|powered by|developed by|dezvoltat de|optimizare seo|agen[tț]ie)/i;
const GENERIC = /^(vezi|click|afl[aă]|cite[sș]te|detalii|mai mult|read more|more|accesea[zș][aă])\b/i;
const SOCIAL = /(facebook|instagram|tiktok|youtube|twitter|linkedin|whatsapp|pinterest)\./i;

export const PHONE_REGEX = /(\+?4?0[\s.-]?7\d{2}[\s.-]?\d{3}[\s.-]?\d{3}|0[23]\d{2}[\s.-]?\d{3}[\s.-]?\d{3})/g;
const IMG_EXT = /\.(jpe?g|png|webp|avif|gif)(?:[?#]|$)/i;

export function classifyLink(label, href = '') {
  if (LEGAL.test(label) || LEGAL.test(href)) return 'legal';
  if (AGENCY.test(label)) return 'agency';
  if (SOCIAL.test(href)) return 'social';
  if (GENERIC.test(label)) return 'generic';
  return 'main';
}

function linkFrom($, el, pageUrl) {
  const $el = $(el);
  const label = stripEmojis($el.text()) || stripEmojis($el.find('img').attr('alt') || '');
  const rawHref = $el.attr('href') || '';
  if (!label || label.length < 2 || label.length > 40 || !rawHref) return null;
  if (/^(javascript:|#+$)/i.test(rawHref)) return null;
  try {
    const url = new URL(rawHref, pageUrl);
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) return null;
    return { label, href: url.href };
  } catch {
    return null;
  }
}

// Alege containerul care seamănă cel mai mult cu meniul principal și separă restul linkurilor.
export function extractNavigation($, pageUrl) {
  const origin = new URL(pageUrl).origin;
  let best = null;
  let bestScore = 0;
  $('nav, header, [role="navigation"], ul, ol, .menu, #menu, .nav, #nav').each((_, el) => {
    const $el = $(el);
    if ($el.closest('footer, #footer, .footer').length) return;
    const links = $el.find('a[href]').toArray().map((a) => linkFrom($, a, pageUrl)).filter(Boolean);
    const internal = links.filter((l) => l.href.startsWith(origin) && classifyLink(l.label, l.href) === 'main');
    if (internal.length < 3) return;
    const noise = links.length - internal.length;
    const score =
      internal.length -
      noise * 1.5 +
      ($el.is('nav, [role="navigation"]') ? 3 : 0) +
      ($el.closest('header, #header, .header').length ? 2 : 0);
    if (score > bestScore) {
      best = internal;
      bestScore = score;
    }
  });

  const allLinks = $('a[href]').toArray().map((a) => linkFrom($, a, pageUrl)).filter(Boolean);
  const dedupe = (items) => {
    const seen = new Set();
    return items.filter((item) => {
      const key = item.href.replace(/\/$/, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const main = dedupe(
    best ||
      allLinks.filter((l) => l.href.startsWith(origin) && classifyLink(l.label, l.href) === 'main'),
  ).slice(0, 12);
  const mainKeys = new Set(main.map((l) => l.href.replace(/\/$/, '')));
  const secondary = dedupe(
    allLinks.filter((l) => {
      if (mainKeys.has(l.href.replace(/\/$/, ''))) return false;
      if (/^(tel|mailto):/i.test(l.href)) return false;
      const kind = classifyLink(l.label, l.href);
      return kind === 'legal' || kind === 'agency' || kind === 'social' || (kind === 'main' && l.href.startsWith(origin));
    }),
  ).slice(0, 15);

  return { main, secondary };
}

// Extrage imaginile folosite ca fundal în CSS (inline, <style> și foi de stil externe).
export function extractCssImages($, pageUrl, stylesheets = []) {
  const found = [];
  const push = (rawUrl, baseUrl, selector) => {
    try {
      const url = new URL(rawUrl.trim(), baseUrl).href;
      if (!/^https?:/i.test(url) || !IMG_EXT.test(url)) return;
      if (!found.some((item) => item.url === url)) found.push({ url, selector: selector.trim().slice(0, 120) });
    } catch {
      // URL invalid
    }
  };
  const scanCss = (css, baseUrl) => {
    for (const rule of String(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const [, selector, body] = rule;
      if (!/background/i.test(body)) continue;
      for (const m of body.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) push(m[2], baseUrl, selector);
    }
  };
  $('[style*="url("]').each((_, el) => {
    const $el = $(el);
    const selector = `${el.tagName}${$el.attr('id') ? `#${$el.attr('id')}` : ''}${($el.attr('class') || '').split(/\s+/).filter(Boolean).map((c) => `.${c}`).join('')}`;
    for (const m of String($el.attr('style')).matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) push(m[2], pageUrl, selector);
  });
  $('style').each((_, el) => scanCss($(el).html() || '', pageUrl));
  for (const sheet of stylesheets) scanCss(sheet.text, sheet.url);
  return found;
}

async function safeFetch(url, { method = 'GET', timeoutMs = 6000 } = {}) {
  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol)) return null;
  await assertPublicUrl(parsed);
  const res = await fetch(parsed, { method, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  return res.ok ? res : null;
}

export async function fetchStylesheets($, pageUrl, { max = 4, maxBytes = 600_000 } = {}) {
  const origin = new URL(pageUrl).origin;
  const hrefs = [];
  $('link[rel~="stylesheet"][href]').each((_, el) => {
    try {
      const href = new URL($(el).attr('href'), pageUrl).href;
      if (/fonts\.googleapis|fontawesome|bootstrapcdn|cdnjs/i.test(href)) return;
      if (!hrefs.includes(href)) hrefs.push(href);
    } catch {
      // ignoră
    }
  });
  hrefs.sort((a, b) => Number(!a.startsWith(origin)) - Number(!b.startsWith(origin)));
  const results = await Promise.all(
    hrefs.slice(0, max).map(async (url) => {
      try {
        const res = await safeFetch(url);
        if (!res) return null;
        const text = (await res.text()).slice(0, maxBytes);
        return { url, text };
      } catch {
        return null;
      }
    }),
  );
  return results.filter(Boolean);
}

const HERO_SELECTOR = /#(hero|slider|banner|showcase|top|header)\b|\.(hero|slider|cover|banner-main|showcase|featured)\b/i;
const TEXTURE_OR_TILE = /(pattern|tile|texture|noise|shadow|gradient|dot|stripe|sprite|spacer|bg[-_]?(repeat|body|dark|light|main|tile|pattern)|background[-_]?tile)/i;

// Alege fotografia principală: evită texturile/tile-urile CSS mici și prioritizează fotografiile reale mari.
export async function pickHeroImage(assets) {
  const candidates = assets
    .filter(
      (a) =>
        (a.role === 'background_image' || a.role === 'content_image') &&
        !TEXTURE_OR_TILE.test(a.url),
    )
    .slice(0, 12);
  if (!candidates.length) return null;
  const scored = await Promise.all(
    candidates.map(async (candidate) => {
      let bytes = 0;
      try {
        const res = await safeFetch(candidate.url, { method: 'HEAD', timeoutMs: 4000 });
        bytes = Number(res?.headers.get('content-length')) || 0;
      } catch {
        bytes = 0;
      }
      // Eliminăm imaginile CSS mici (sub 25 KB sunt de regulă texturi/tile-uri, nu fotografii hero)
      if (candidate.role === 'background_image' && bytes > 0 && bytes < 25_000) {
        return { ...candidate, bytes, score: -1 };
      }
      const isPhotoExt = /\.(jpe?g|webp|avif)(?:[?#]|$)/i.test(candidate.url);
      const selectorBoost =
        candidate.selector && HERO_SELECTOR.test(candidate.selector) && bytes >= 35_000 ? 120_000 : 0;
      const photoBoost = isPhotoExt ? 45_000 : 0;
      const contentBoost = candidate.role === 'content_image' ? 30_000 : 0;
      return { ...candidate, bytes, score: bytes + selectorBoost + photoBoost + contentBoost };
    }),
  );
  const valid = scored.filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  const winner = valid[0] || scored[0];
  return winner && winner.score >= 0 ? { url: winner.url, alt: winner.alt || null, source: winner.role } : null;
}

// Imaginile care probabil conțin text important (bannere, telefon, program, ofertă).
export function selectOcrCandidates(assets, max = 6) {
  const keyword = /(banner|ofert|promo|reducer|livrare|program|orar|telefon|phone|tel|clock|ceas|timp|time|contact|header|top|info)/i;
  const skip = /(facebook|instagram|whatsapp|tiktok|youtube|arrow|sageata|icon-?\w*social|sprite|loader|spinner)/i;
  const prioritized = [
    ...assets.filter((a) => a.role === 'banner'),
    ...assets.filter((a) => a.role === 'decorative_ui'),
    ...assets.filter((a) => (a.role === 'content_image' || a.role === 'background_image') && !a.alt && keyword.test(a.url)),
  ];
  const unique = [];
  for (const asset of prioritized) {
    if (skip.test(asset.url) || unique.some((u) => u.url === asset.url)) continue;
    unique.push(asset);
    if (unique.length >= max) break;
  }
  return unique;
}

export function normalizePhone(phone) {
  return String(phone).replace(/[^\d+]/g, '');
}

export function findPhones(text) {
  const phones = [];
  for (const m of String(text || '').matchAll(PHONE_REGEX)) {
    const clean = stripEmojis(m[1]);
    if (!phones.some((p) => normalizePhone(p) === normalizePhone(clean))) phones.push(clean);
  }
  return phones;
}

const truncate = (value, max) => (value.length > max ? `${value.slice(0, max - 1).trim()}…` : value);

// Fapte esențiale derivate direct din textul paginii și din textul citit în imagini.
export function deriveKeyFacts({ textBlocks = [], headings = [], imageText = [], phones = [] }) {
  const lines = [
    ...imageText.map((i) => i.text),
    ...headings.map((h) => h.text),
    ...textBlocks,
  ]
    .flatMap((value) => String(value || '').split(/\n+/))
    .map(stripEmojis)
    .filter((value) => value.length >= 3);

  const facts = [];
  const take = (label, predicate) => {
    const line = lines.find((l) => predicate(l) && !facts.some((f) => f.value === truncate(l, 140)));
    if (line) facts.push({ label, value: truncate(line, 140) });
  };

  take('OFERTĂ', (l) => !/livrare/i.test(l) && /(\d\s*\+\s*\d|din partea casei|gratis|gratuit|reducere|-\s?\d+\s?%|ofert[aă])/i.test(l));
  if (phones.length) facts.push({ label: 'COMENZI TELEFONICE', value: phones.slice(0, 3).join(' / '), href: `tel:${normalizePhone(phones[0])}` });
  take('PROGRAM', (l) => /\b\d{1,2}\s*[:.]?\s*\d{0,2}\s*[-–]\s*\d{1,2}\s*[:.]?\s*\d{0,2}\b/.test(l) && !new RegExp(PHONE_REGEX.source).test(l));
  take('TIMP DE LIVRARE', (l) => /\b\d{1,3}\s*min\b/i.test(l));
  take('ZONE DE LIVRARE', (l) => /livrare/i.test(l));
  return facts.slice(0, 4);
}

const fold = (value) =>
  String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Verifică dacă o valoare (de ex. un fapt propus de AI) este susținută de textul sursă.
export function isSupportedBySource(value, corpus) {
  const v = fold(value);
  const source = fold(corpus);
  const sourceDigits = source.replace(/\D/g, ' ');
  const digitGroups = v.match(/\d+/g) || [];
  if (digitGroups.some((group) => !sourceDigits.includes(group))) return false;
  const words = v.split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  if (!words.length) return digitGroups.length > 0;
  const hits = words.filter((w) => source.includes(w)).length;
  return hits / words.length >= 0.6;
}
