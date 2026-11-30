// Accessibility analysis: axe-core on JSDOM (without color-contrast) + static cheerio rules.
import { finding, htmlPages, load, normalizeSpace, snippetOf, truncate } from './utils.js';

const C = 'accessibility';

export const ACCESSIBILITY_LIMITATIONS = [
  'Color contrast (color-contrast) is disabled on static pages because JSDOM does not compute real CSS styles or visual layout.',
];

const IMPACT_TO_SEVERITY = {
  critical: 'critical',
  serious: 'high',
  moderate: 'medium',
  minor: 'low',
};

const AXE_TRANSLATIONS = {
  'image-alt': {
    title: 'Images missing alternative text for screen readers',
    whyItMatters: 'Screen reader users cannot understand image content when the alt attribute is missing.',
    recommendation: 'Add a descriptive alt attribute to informative images, or alt="" to purely decorative ones.',
  },
  label: {
    title: 'Form inputs missing an associated <label>',
    whyItMatters: 'Without an associated label, keyboard and screen reader users do not know what data to enter.',
    recommendation: 'Associate every <input>, <select>, and <textarea> with a visible <label for="id"> or aria-label.',
  },
  'select-name': {
    title: 'Dropdown (<select>) missing an accessible name',
    whyItMatters: 'Screen readers cannot announce the purpose of a select menu without a label.',
    recommendation: 'Add a <label for="…"> linked to the <select> element or an aria-label attribute.',
  },
  'button-name': {
    title: 'Button missing accessible text or name',
    whyItMatters: 'An icon-only button without text is announced simply as "button" by screen readers.',
    recommendation: 'Add visible text inside <button> or an aria-label describing the action (e.g., aria-label="Close menu").',
  },
  'link-name': {
    title: 'Link missing accessible text',
    whyItMatters: 'Empty links or image-only links without alt text do not tell assistive technology users where they lead.',
    recommendation: 'Add descriptive text inside <a>, an aria-label, or alt text on the image inside the link.',
  },
  'html-has-lang': {
    title: 'The <html> element is missing a lang attribute',
    whyItMatters: 'Screen readers require the lang attribute to select the correct speech synthesis language.',
    recommendation: 'Add lang="en" (or the page language code) to the <html> tag.',
  },
  'html-lang-valid': {
    title: 'The lang attribute on <html> is not a valid language code',
    whyItMatters: 'An invalid language code prevents screen readers from using proper pronunciation.',
    recommendation: 'Use a valid ISO 639-1 code such as lang="en" or lang="ro".',
  },
  'landmark-one-main': {
    title: 'Page is missing a <main> landmark',
    whyItMatters: 'A <main> landmark lets screen reader users jump directly to the primary content.',
    recommendation: 'Wrap the main content of the page in a single <main> element.',
  },
  region: {
    title: 'Content placed outside semantic landmarks',
    whyItMatters: 'Semantic landmarks (<header>, <nav>, <main>, <footer>) enable fast navigation with assistive technologies.',
    recommendation: 'Organize page sections inside semantic HTML5 landmarks (<header>, <nav>, <main>, <footer>).',
  },
  'aria-roles': {
    title: 'ARIA role attribute has an invalid value',
    whyItMatters: 'Invalid ARIA roles are ignored or misinterpreted by assistive technologies.',
    recommendation: 'Check spelling and use only valid roles defined in the WAI-ARIA specification.',
  },
  'aria-valid-attr': {
    title: 'Unknown or misspelled ARIA attribute',
    whyItMatters: 'Invalid ARIA attributes fail to convey expected semantics to screen readers.',
    recommendation: 'Fix the attribute name according to the WAI-ARIA specification (e.g., aria-label, aria-expanded).',
  },
  'aria-required-attr': {
    title: 'Element with ARIA role is missing required attributes',
    whyItMatters: 'Some ARIA roles require state attributes (e.g., aria-checked, aria-expanded) to function properly.',
    recommendation: 'Add the required ARIA attributes for the role or use the native HTML equivalent.',
  },
  'duplicate-id-aria': {
    title: 'Duplicate ID used in ARIA or label references',
    whyItMatters: 'Duplicate IDs cause <label for="…"> or aria-labelledby to reference the wrong element.',
    recommendation: 'Ensure every id attribute is unique within the page.',
  },
  'frame-title': {
    title: '<iframe> element missing a title attribute',
    whyItMatters: 'Without a title, screen reader users cannot tell what an embedded frame contains (map, video, form).',
    recommendation: 'Add a descriptive title attribute to every <iframe> (e.g., title="Location map").',
  },
};

let axeModPromise = null;
async function loadAxeAndJsdom() {
  if (!axeModPromise) {
    axeModPromise = Promise.all([import('jsdom'), import('axe-core')])
      .then(([jsdomMod, axeMod]) => ({
        JSDOM: jsdomMod.JSDOM ?? jsdomMod.default?.JSDOM,
        axe: axeMod.default ?? axeMod,
      }))
      .catch(() => null);
  }
  return axeModPromise;
}

async function runAxeOnPage(page, tools) {
  if (!tools?.JSDOM || !tools?.axe?.source) return null;
  let dom;
  try {
    dom = new tools.JSDOM(page.html, {
      url: page.url || 'https://example.com/',
      runScripts: 'outside-only',
    });
    dom.window.eval(tools.axe.source);
    const results = await dom.window.axe.run(dom.window.document.documentElement, {
      resultTypes: ['violations'],
      rules: {
        'color-contrast': { enabled: false },
      },
    });
    return results?.violations ?? [];
  } catch {
    return null;
  } finally {
    try {
      dom?.window?.close();
    } catch {
      // ignore close errors
    }
  }
}

function hasAccessibleName($, el) {
  const $el = $(el);
  if (normalizeSpace($el.text())) return true;
  if (normalizeSpace($el.attr('aria-label'))) return true;
  if (normalizeSpace($el.attr('title'))) return true;
  const labelledBy = normalizeSpace($el.attr('aria-labelledby'));
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/)) {
      if (id && normalizeSpace($(`[id="${id.replace(/"/g, '')}"]`).text())) return true;
    }
  }
  const imgAlt = $el.find('img[alt]').toArray().some((img) => normalizeSpace($(img).attr('alt')).length > 0);
  if (imgAlt) return true;
  const svgTitle = $el.find('svg title').toArray().some((t) => normalizeSpace($(t).text()).length > 0);
  return svgTitle;
}

function runStaticChecks(page, coveredRules = new Set()) {
  const $ = load(page);
  const url = page.url;
  const out = [];

  if (!coveredRules.has('image-alt')) {
    const missingAlt = $('img').toArray().filter((el) => {
      const $el = $(el);
      if ($el.attr('alt') !== undefined) return false;
      if ($el.attr('aria-hidden') === 'true') return false;
      if (/^(presentation|none)$/i.test($el.attr('role') || '')) return false;
      return true;
    });
    if (missingAlt.length > 0) {
      out.push(finding({
        ruleId: 'accessibility.image-alt',
        category: C,
        severity: missingAlt.length >= 3 ? 'high' : 'medium',
        pageUrl: url,
        title: AXE_TRANSLATIONS['image-alt'].title,
        evidence: {
          summary: `${missingAlt.length} <img> element(s) are missing an alt attribute`,
          snippet: snippetOf($, missingAlt[0]),
          value: missingAlt.length,
          expected: 'alt attribute present on all <img> elements',
        },
        whyItMatters: AXE_TRANSLATIONS['image-alt'].whyItMatters,
        recommendation: AXE_TRANSLATIONS['image-alt'].recommendation,
        effort: 'low',
        source: 'rule',
      }));
    }
  }

  if (!coveredRules.has('label') && !coveredRules.has('select-name')) {
    const unlabeled = $('input, select, textarea').toArray().filter((el) => {
      const $el = $(el);
      const tag = (el.tagName || el.name || '').toLowerCase();
      if (tag === 'input') {
        const type = ($el.attr('type') || 'text').toLowerCase();
        if (['hidden', 'submit', 'reset', 'button', 'image'].includes(type)) return false;
      }
      if ($el.attr('aria-hidden') === 'true' || $el.attr('hidden') !== undefined) return false;
      if (normalizeSpace($el.attr('aria-label')) || normalizeSpace($el.attr('aria-labelledby')) || normalizeSpace($el.attr('title'))) return false;
      if ($el.closest('label').length && normalizeSpace($el.closest('label').text())) return false;
      const id = normalizeSpace($el.attr('id'));
      if (id && $(`label[for="${id.replace(/"/g, '')}"]`).length) return false;
      return true;
    });
    if (unlabeled.length > 0) {
      out.push(finding({
        ruleId: 'accessibility.label',
        category: C,
        severity: 'high',
        pageUrl: url,
        title: AXE_TRANSLATIONS.label.title,
        evidence: {
          summary: `${unlabeled.length} form field(s) lack a <label> or aria-label`,
          snippet: snippetOf($, unlabeled[0]),
          value: unlabeled.length,
          expected: '<label for="id"> or aria-label on every input',
        },
        whyItMatters: AXE_TRANSLATIONS.label.whyItMatters,
        recommendation: AXE_TRANSLATIONS.label.recommendation,
        effort: 'low',
        source: 'rule',
      }));
    }
  }

  if (!coveredRules.has('button-name')) {
    const emptyButtons = $('button, [role="button"], input[type="button"], input[type="submit"]').toArray().filter((el) => {
      const $el = $(el);
      if ($el.attr('aria-hidden') === 'true' || $el.attr('hidden') !== undefined) return false;
      const tag = (el.tagName || el.name || '').toLowerCase();
      if (tag === 'input') return !normalizeSpace($el.attr('value')) && !normalizeSpace($el.attr('aria-label')) && !normalizeSpace($el.attr('title'));
      return !hasAccessibleName($, el);
    });
    if (emptyButtons.length > 0) {
      out.push(finding({
        ruleId: 'accessibility.button-name',
        category: C,
        severity: 'high',
        pageUrl: url,
        title: AXE_TRANSLATIONS['button-name'].title,
        evidence: {
          summary: `${emptyButtons.length} button(s) have no text or aria-label`,
          snippet: snippetOf($, emptyButtons[0]),
          value: emptyButtons.length,
          expected: 'visible text or descriptive aria-label',
        },
        whyItMatters: AXE_TRANSLATIONS['button-name'].whyItMatters,
        recommendation: AXE_TRANSLATIONS['button-name'].recommendation,
        effort: 'low',
        source: 'rule',
      }));
    }
  }

  if (!coveredRules.has('link-name')) {
    const emptyLinks = $('a[href]').toArray().filter((el) => {
      const $el = $(el);
      if ($el.attr('aria-hidden') === 'true' || $el.attr('hidden') !== undefined) return false;
      return !hasAccessibleName($, el);
    });
    if (emptyLinks.length > 0) {
      out.push(finding({
        ruleId: 'accessibility.link-name',
        category: C,
        severity: 'high',
        pageUrl: url,
        title: AXE_TRANSLATIONS['link-name'].title,
        evidence: {
          summary: `${emptyLinks.length} <a> link(s) lack text or an accessible name`,
          snippet: snippetOf($, emptyLinks[0]),
          value: emptyLinks.length,
          expected: 'text inside <a>, aria-label, or alt on the nested image',
        },
        whyItMatters: AXE_TRANSLATIONS['link-name'].whyItMatters,
        recommendation: AXE_TRANSLATIONS['link-name'].recommendation,
        effort: 'low',
        source: 'rule',
      }));
    }
  }

  if (!coveredRules.has('html-has-lang')) {
    const lang = normalizeSpace($('html').attr('lang'));
    if (!lang) {
      out.push(finding({
        ruleId: 'accessibility.html-has-lang',
        category: C,
        severity: 'medium',
        pageUrl: url,
        title: AXE_TRANSLATIONS['html-has-lang'].title,
        evidence: {
          summary: 'The <html> element does not define a lang attribute',
          snippet: truncate(page.html.match(/<html[^>]*>/i)?.[0] ?? '<html>', 120),
          expected: '<html lang="en">',
        },
        whyItMatters: AXE_TRANSLATIONS['html-has-lang'].whyItMatters,
        recommendation: AXE_TRANSLATIONS['html-has-lang'].recommendation,
        effort: 'low',
        source: 'rule',
      }));
    }
  }

  return out;
}

export async function run(crawlResult) {
  const pages = htmlPages(crawlResult);
  const findings = [];
  const tools = await loadAxeAndJsdom();

  for (const page of pages) {
    const coveredByAxe = new Set();
    const violations = await runAxeOnPage(page, tools);

    if (Array.isArray(violations)) {
      for (const v of violations) {
        if (!v?.id || v.id === 'color-contrast') continue;
        coveredByAxe.add(v.id);
        const nodes = Array.isArray(v.nodes) ? v.nodes : [];
        const firstNode = nodes[0];
        const tr = AXE_TRANSLATIONS[v.id];
        const severity = IMPACT_TO_SEVERITY[v.impact] || 'medium';
        findings.push(finding({
          ruleId: `accessibility.${v.id}`,
          category: C,
          severity,
          pageUrl: page.url,
          title: tr?.title ?? `Accessibility issue: ${truncate(v.help || v.id, 100)}`,
          evidence: {
            summary: `${nodes.length || 1} affected element(s) on the page (${v.id})`,
            snippet: truncate(firstNode?.html || firstNode?.target?.join(', ') || '', 300),
            value: nodes.length || 1,
            expected: tr ? undefined : truncate(v.help, 140),
          },
          whyItMatters: tr?.whyItMatters ?? `${normalizeSpace(v.description || v.help || 'Element violates WCAG accessibility guidelines.')}`,
          recommendation: tr?.recommendation ?? `Fix the flagged elements according to WCAG rule "${v.id}" (${normalizeSpace(v.help || '')}).`,
          effort: nodes.length > 10 ? 'medium' : 'low',
          source: 'axe-core',
        }));
      }
    }

    findings.push(...runStaticChecks(page, coveredByAxe));
  }

  return findings;
}
