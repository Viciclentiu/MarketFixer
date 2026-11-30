import * as cheerio from 'cheerio';
import { isHex, contrastRatio, readableOn, hueDistance, relativeLuminance } from './color.js';
import { isSupportedBySource, normalizePhone } from './enrich.js';

const text = (value) =>
  String(value ?? '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}★☆✦✧✓✔✕✖]/gu, '')
    .trim();
const escape = (value) =>
  text(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const list = (value) => (Array.isArray(value) ? value : []);
const length = (value, fallback) =>
  /^(?:0|\d+(?:\.\d+)?(?:px|rem|em|%|vw|ch))$/.test(String(value)) ? String(value) : fallback;
const font = (value, fallback) => (/^[\w -]{1,80}$/.test(value || '') ? value : fallback);

function buildDefaultColors(brandPalette = []) {
  const brandPrimary = brandPalette[0] && isHex(brandPalette[0]) ? brandPalette[0] : '#c8232c';
  const brandAccent = brandPalette[1] && isHex(brandPalette[1]) ? brandPalette[1] : '#f59e0b';
  return {
    background: '#0f1115',
    surface: '#181b21',
    text: '#f5f6f8',
    mutedText: '#a8b0bd',
    primary: brandPrimary,
    onPrimary: readableOn(brandPrimary, '#ffffff', '#111111'),
    border: '#2a2f3a',
    focus: brandAccent,
  };
}

function resolveColors(aiColors, fallbackColors, brandPalette = []) {
  const pick = (key) => (isHex(aiColors?.[key]) ? aiColors[key].trim() : fallbackColors[key]);
  const background = pick('background');
  const isDarkBg = relativeLuminance(background) < 0.25;
  let surface = pick('surface');
  if (contrastRatio(surface, background) < 1.08) {
    surface = isDarkBg ? '#181b21' : '#f4f5f7';
  }

  let primary = pick('primary');
  // Ancorăm culoarea principală în paleta reală a brandului dacă AI-ul a ales o nuanță complet străină
  if (brandPalette.length > 0 && brandPalette.every((b) => hueDistance(primary, b) > 65)) {
    primary = brandPalette[0];
  }

  let focus = pick('focus');
  if (contrastRatio(focus, background) < 2.2) {
    focus = brandPalette[1] || primary;
  }

  let textColor = pick('text');
  if (contrastRatio(textColor, background) < 4.5) {
    textColor = readableOn(background, '#f5f6f8', '#14171c');
  }

  let mutedText = pick('mutedText');
  if (contrastRatio(mutedText, background) < 3.4) {
    mutedText = isDarkBg ? '#b4bcc9' : '#4b5563';
  }

  const border = pick('border');
  const onPrimary = readableOn(primary, '#ffffff', '#111111');

  return {
    background,
    surface,
    text: textColor,
    mutedText,
    primary,
    onPrimary,
    border,
    focus,
  };
}

export function buildEvidenceBasedSpec(input) {
  const content = input.extractedContent;
  const brandPalette = list(input.brandSignals?.brandPalette);
  const evidence = [];
  const sections = [
    {
      id: 'introduction',
      type: 'hero',
      heading: content.headings[0]?.text || content.title || content.siteName,
      body: content.metaDescription || content.textBlocks[0] || '',
      layout: { variant: 'stack' },
      assets: [],
      actions: input.navigation?.[1]
        ? [{ label: `Vezi ${input.navigation[1].label}`, href: input.navigation[1].href }]
        : [],
      items: [],
      evidenceRefs: ['source-title'],
    },
  ];
  evidence.push({
    id: 'source-title',
    sourceField: 'extractedContent.title',
    sourceExcerpt: content.title || content.siteName,
  });

  const menuCategories = list(input.navigation).filter((n) => !/^(home|acas[aă]|contact)$/i.test(n.label));
  if (menuCategories.length >= 3) {
    const contentImages = list(input.assets).filter(
      (a) => a.role === 'content_image' && a.url !== input.heroImage?.url,
    );
    sections.push({
      id: 'categorii',
      type: 'categories',
      heading: 'Categorii din meniu',
      body: 'Accesează direct secțiunile disponibile pe site.',
      layout: { variant: 'grid', columns: Math.min(4, Math.max(2, menuCategories.length >= 6 ? 3 : 2)) },
      assets: [],
      actions: [],
      items: menuCategories.map((cat, idx) => ({
        heading: cat.label,
        body: '',
        price: '',
        actions: [{ label: 'Deschide', href: cat.href }],
        assets: contentImages[idx] ? [contentImages[idx]] : [],
      })),
      evidenceRefs: ['source-title'],
    });
  }

  content.textBlocks.slice(0, 6).forEach((body, index) => {
    const id = `source-text-${index}`;
    evidence.push({ id, sourceField: `extractedContent.textBlocks[${index}]`, sourceExcerpt: body });
    sections.push({
      id: `content-${index + 1}`,
      type: 'content',
      body,
      items: [],
      actions: [],
      assets: [],
      layout: { variant: 'stack' },
      evidenceRefs: [id],
    });
  });

  return {
    provider: 'rules',
    skillsApplied: [],
    limitations: ['Structură de bază generată din conținutul sursă, fără proiectare AI.'],
    pageUnderstanding: {
      siteType: 'unknown',
      confidence: 'low',
      uncertainties: ['Tipul paginii nu a fost evaluat de AI.'],
    },
    designPlan: { layoutConcept: 'Conținutul sursă organizat clar.', signatureElement: null },
    seo: {
      title: content.title || content.siteName,
      metaDescription: content.metaDescription || content.textBlocks[0] || '',
    },
    design: {
      direction: 'Prezentare curată cu contrast ridicat ancorată în culorile brandului.',
      colors: buildDefaultColors(brandPalette),
      typography: {
        displayFont: 'Barlow Condensed',
        bodyFont: 'Plus Jakarta Sans',
        utilityFont: 'JetBrains Mono',
        bodySize: '16px',
        bodyLineHeight: '1.6',
        headingScale: ['3.25rem', '2rem', '1.25rem'],
      },
      layout: {
        maxContentWidth: '76rem',
        borderRadius: '10px',
        spacingScale: ['8px', '16px', '24px', '56px'],
      },
      customCss: '',
    },
    heroImage: input.heroImage || null,
    keyFacts: list(content.keyFacts),
    primaryPhone: list(content.contacts?.phones)[0] || null,
    navigation: {
      preserveExistingDestinations: true,
      items: list(input.navigation),
      footerItems: list(input.secondaryNavigation),
    },
    sections,
    evidence,
    preservedInteractions: input.existingInteractions,
    auditResolutionPlan: [],
    validationChecklist: [],
  };
}

// Keep model choices while restricting destinations, images and facts to the source page.
export function normalizeDesignSpec(data, input, fallback) {
  if (
    !data ||
    !Array.isArray(data.sections) ||
    !data.sections.length ||
    data.sections.some((section) => !section || typeof section !== 'object' || Array.isArray(section))
  ) {
    throw new Error('Răspunsul AI nu conține o structură validă de secțiuni. Generează din nou designul.');
  }

  const absolute = (value) => {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(String(value), input.pageUrl);
      return /^(https?:|tel:|mailto:)$/.test(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  };

  const sourceLinks = [
    ...list(input.navigation),
    ...list(input.secondaryNavigation),
    ...list(input.existingInteractions),
    ...list(input.sourceLinks).map((href) => ({ href })),
    ...list(input.extractedContent?.contacts?.emails).map((email) => ({ href: `mailto:${email}` })),
    ...list(input.extractedContent?.contacts?.phones).map((phone) => ({
      href: `tel:${normalizePhone(phone)}`,
    })),
    { href: input.pageUrl },
  ];
  const knownLinks = new Set(sourceLinks.map((link) => absolute(link.href)).filter(Boolean));

  const ids = new Set();
  const sections = data.sections.map((section, index) => {
    let id = text(section.id).replace(/[^a-zA-Z0-9_-]/g, '-') || `section-${index + 1}`;
    if (ids.has(id)) id = `${id}-${index + 1}`;
    while (ids.has(id)) id += '-section';
    ids.add(id);
    return { ...section, id };
  });

  const href = (value) => {
    if (typeof value !== 'string' || !value) return null;
    if (value.startsWith('#') && ids.has(value.slice(1))) return value;
    const resolved = absolute(value);
    return knownLinks.has(resolved) ? resolved : null;
  };
  const action = (value) => {
    const destination = href(value?.href);
    return destination && value?.label ? { ...value, label: text(value.label), href: destination } : null;
  };

  const logoUrl = input.brandSignals?.logoUrl || input.assets?.find((a) => a.role === 'logo')?.url || null;
  const asset = (value, { allowLogo = false } = {}) => {
    const url = absolute(typeof value === 'string' ? value : value?.url);
    if (!url) return null;
    if (!allowLogo && logoUrl && url === logoUrl) return null;
    const original = list(input.assets).find((item) => item.url === url);
    if (!original) return null;
    if (!allowLogo && original.role === 'logo') return null;
    return { ...original };
  };

  const variants = new Set(['stack', 'split', 'grid', 'editorial']);
  const normalizedSections = sections.map((section) => ({
    ...section,
    type: text(section.type || 'content'),
    heading: text(section.heading),
    body: text(section.body),
    actions: list(section.actions).map(action).filter(Boolean),
    assets: list(section.assets)
      .map((a) => asset(a, { allowLogo: false }))
      .filter(Boolean),
    items: list(section.items)
      .map((item) => {
        if (typeof item === 'string') return { body: text(item), actions: [], assets: [] };
        if (!item || typeof item !== 'object') return null;
        return {
          title: text(item.title),
          heading: text(item.heading || item.title || item.label),
          body: text(item.body || item.description || item.text),
          price: list(input.extractedContent?.prices).includes(item.price) ? item.price : '',
          actions: [
            ...list(item.actions),
            ...(item.action ? [item.action] : []),
            ...(item.href ? [{ href: item.href, label: item.label || item.title || item.heading }] : []),
          ]
            .map(action)
            .filter(Boolean),
          assets: [
            ...list(item.assets),
            ...(item.asset ? [item.asset] : []),
            ...(item.image ? [item.image] : []),
          ]
            .map((a) => asset(a, { allowLogo: false }))
            .filter(Boolean),
        };
      })
      .filter(Boolean),
    layout: {
      ...section.layout,
      variant: variants.has(section.layout?.variant) ? section.layout.variant : 'stack',
      columns: Math.min(4, Math.max(1, Number.parseInt(section.layout?.columns, 10) || 3)),
    },
  }));

  // Meniul principal păstrează exclusiv linkurile din input.navigation (fără cookies/GDPR/agenție)
  const allowedMainHrefs = new Set(list(input.navigation).map((n) => absolute(n.href)).filter(Boolean));
  const aiNav = list(data.navigation?.items)
    .map(action)
    .filter((item) => item && allowedMainHrefs.has(item.href));
  const navigation = aiNav.length >= 3 ? aiNav.slice(0, 12) : list(input.navigation).slice(0, 12);
  const footerItems = list(input.secondaryNavigation);

  // Validăm heroImage (preferăm ce a ales AI dacă e imagine validă, altfel input.heroImage)
  const heroCandidate = asset(data.heroImage, { allowLogo: false }) || input.heroImage || null;

  // Faptele esențiale verificate (ofertă, telefoane, program, livrare)
  const sourceCorpus = [
    input.extractedContent?.title,
    input.extractedContent?.metaDescription,
    ...list(input.extractedContent?.headings).map((h) => h.text),
    ...list(input.extractedContent?.textBlocks),
    ...list(input.extractedContent?.imageText).map((i) => i.text),
    ...list(input.extractedContent?.contacts?.phones),
  ]
    .filter(Boolean)
    .join('\n');

  const aiKeyFacts = list(data.keyFacts)
    .filter((f) => f && f.label && f.value && isSupportedBySource(f.value, sourceCorpus))
    .map((f) => ({
      label: text(f.label),
      value: text(f.value),
      href: href(f.href),
    }));
  const keyFacts = [...aiKeyFacts];
  for (const derived of list(input.extractedContent?.keyFacts)) {
    if (!keyFacts.some((k) => k.label.toLowerCase() === derived.label.toLowerCase())) {
      keyFacts.push(derived);
    }
  }

  const signature = data.designPlan?.signatureElement;
  const brandPalette = list(input.brandSignals?.brandPalette);
  const colors = resolveColors(data.design?.colors, fallback.design.colors, brandPalette);

  return {
    ...fallback,
    ...data,
    seo: {
      title: text(data.seo?.title || fallback.seo.title),
      metaDescription: text(data.seo?.metaDescription || fallback.seo.metaDescription),
    },
    designPlan: {
      ...data.designPlan,
      signatureElement: signature?.title
        ? {
            label: text(signature.label),
            title: text(signature.title),
            description: text(signature.description),
            highlightValue: text(signature.highlightValue),
            actionLabel: text(signature.actionLabel),
            actionHref: href(signature.actionHref),
          }
        : null,
    },
    design: {
      ...fallback.design,
      ...data.design,
      colors,
      typography: { ...fallback.design.typography, ...data.design?.typography },
      layout: { ...fallback.design.layout, ...data.design?.layout },
      customCss: typeof data.design?.customCss === 'string' ? data.design.customCss : '',
    },
    heroImage: heroCandidate,
    keyFacts: keyFacts.slice(0, 4),
    primaryPhone: list(input.extractedContent?.contacts?.phones)[0] || null,
    sections: normalizedSections,
    navigation: {
      preserveExistingDestinations: true,
      items: navigation,
      footerItems,
    },
    preservedInteractions: input.existingInteractions,
    evidence: list(data.evidence).filter(
      (entry) => entry && typeof entry === 'object' && entry.sourceField && entry.sourceExcerpt,
    ),
    auditResolutionPlan:
      list(data.auditResolutionPlan).length > 0
        ? list(data.auditResolutionPlan)
        : list(input.auditFindings).map((f) => ({
            findingId: f.findingId,
            proposedChange: `Corectat ${f.ruleId}: ${f.title}`,
            implementationRequired: 'Structură semantică, ierarhie de titluri și contrast verificat.',
            verificationRequired: 'Verificare pe mobil și desktop.',
          })),
    limitations: [
      ...list(data.limitations),
      ...(list(input.existingInteractions).some((item) => item.type === 'form')
        ? [
            'Formularele existente sunt disponibile în vizualizarea Site original; integrarea lor în designul nou necesită implementare.',
          ]
        : []),
    ],
  };
}

export function generateCssFromSpec(spec) {
  const c = spec.design.colors;
  const t = spec.design.typography;
  const layout = spec.design.layout;
  const display = font(t.displayFont, 'Barlow Condensed');
  const body = font(t.bodyFont, 'Plus Jakarta Sans');
  const utility = font(t.utilityFont, 'JetBrains Mono');
  const fonts = [...new Set([display, body, utility])]
    .map((name) => `family=${encodeURIComponent(name)}:wght@400;500;600;700;800`)
    .join('&');
  const spacing = list(layout.spacingScale).map((value) => length(value, '1.25rem'));
  const headings = list(t.headingScale);
  const isDark = relativeLuminance(c.background) < 0.25;

  return `/* MarketFixer — design construit din specificația paginii */
@import url('https://fonts.googleapis.com/css2?${fonts}&display=swap');
:root {
  --mf-bg: ${c.background};
  --mf-surface: ${c.surface};
  --mf-text: ${c.text};
  --mf-muted: ${c.mutedText};
  --mf-primary: ${c.primary};
  --mf-on-primary: ${c.onPrimary};
  --mf-border: ${c.border};
  --mf-focus: ${c.focus};
  --mf-font-display: '${display}', system-ui, sans-serif;
  --mf-font-body: '${body}', system-ui, sans-serif;
  --mf-font-utility: '${utility}', monospace;
  --mf-max-width: ${length(layout.maxContentWidth, '76rem')};
  --mf-radius: ${length(layout.borderRadius, '10px')};
  --mf-body-size: ${length(t.bodySize, '16px')};
  --mf-line-height: ${/^[1-2](?:\.\d+)?$/.test(String(t.bodyLineHeight)) ? t.bodyLineHeight : '1.6'};
  --mf-h1: ${length(headings[0], '3.25rem')};
  --mf-h2: ${length(headings[1], '2rem')};
  --mf-h3: ${length(headings[2], '1.25rem')};
  ${spacing.map((value, index) => `--mf-space-${index + 1}: ${value};`).join('\n  ')}
  --mf-gap: ${spacing[2] || '1.5rem'};
  --mf-section-space: ${spacing.at(-1) || '3.75rem'};
}

body.mf-redesign-active { margin: 0 !important; padding: 0 !important; background: var(--mf-bg) !important; background-image: none !important; color: var(--mf-text) !important; overflow-x: hidden; }
body.mf-redesign-active #mf-original-site-wrapper { display: none !important; }
body:not(.mf-redesign-active) #mf-ai-showcase { display: none !important; }

.mf-FloatingBar {
  position: sticky; top: 0; z-index: 9999;
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .75rem;
  padding: .6rem 1.25rem; background: #0a0c10; color: #e5e7eb;
  border-bottom: 1px solid #232730; font: 500 13px/1.3 system-ui, sans-serif;
}
.mf-FloatingBar__meta { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; }
.mf-FloatingBar__tag { background: var(--mf-primary); color: var(--mf-on-primary); padding: .2rem .55rem; border-radius: 4px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.mf-FloatingBar__model { color: #9ca3af; font-size: 12px; }
.mf-FloatingBar__actions { display: flex; gap: .5rem; }
.mf-FloatingBar button {
  padding: .42rem .9rem; border-radius: 6px; border: 1px solid #374151;
  background: #161a22; color: #d1d5db; cursor: pointer; font-size: 12px; font-weight: 600;
  transition: background .15s ease, color .15s ease;
}
.mf-FloatingBar button:hover { background: #262c38; color: #ffffff; }
.mf-FloatingBar__btn--active { background: #ffffff !important; color: #0a0c10 !important; border-color: #ffffff !important; }

.mf-page { background: var(--mf-bg); color: var(--mf-text); font-family: var(--mf-font-body); font-size: var(--mf-body-size); line-height: var(--mf-line-height); overflow-wrap: anywhere; -webkit-font-smoothing: antialiased; }
.mf-page, .mf-page * { box-sizing: border-box; }
.mf-container { width: min(100% - 2.5rem, var(--mf-max-width)); margin-inline: auto; }

.mf-page h1, .mf-page h2, .mf-page h3 { font-family: var(--mf-font-display); line-height: 1.1; letter-spacing: -0.01em; margin: 0 0 .85rem; color: var(--mf-text); font-weight: 800; }
.mf-page h1 { font-size: clamp(2.1rem, 4.5vw, var(--mf-h1)); }
.mf-page h2 { font-size: clamp(1.5rem, 3vw, var(--mf-h2)); }
.mf-page h3 { font-size: var(--mf-h3); }
.mf-page p { margin: 0 0 1rem; white-space: pre-line; color: var(--mf-muted); }
.mf-page p:last-child { margin-bottom: 0; }
.mf-page a { color: var(--mf-primary); text-decoration: none; transition: opacity .15s ease, color .15s ease; }
.mf-page img { display: block; max-width: 100%; height: auto; border-radius: var(--mf-radius); }
.mf-page :focus-visible, .mf-FloatingBar :focus-visible { outline: 3px solid var(--mf-focus); outline-offset: 3px; }

/* Header curat pe un singur rând, fără suprapuneri */
.mf-topbar {
  position: relative; z-index: 900;
  background: ${isDark ? 'rgba(15, 17, 21, 0.96)' : '#ffffff'};
  border-bottom: 1px solid var(--mf-border);
  padding-block: .9rem;
}
.mf-topbar__inner {
  display: flex; align-items: center; justify-content: space-between;
  gap: 1.25rem; flex-wrap: nowrap;
}
.mf-brand {
  display: inline-flex; align-items: center; gap: .7rem; flex-shrink: 0;
  color: var(--mf-text) !important; font-family: var(--mf-font-display);
  font-size: 1.35rem; font-weight: 800; letter-spacing: .01em;
}
.mf-brand img { height: 42px; width: auto; max-width: 130px; object-fit: contain; border-radius: 4px; }
.mf-nav {
  display: flex; align-items: center; justify-content: center;
  gap: .25rem 1.35rem; flex: 1; min-width: 0; overflow: hidden;
}
.mf-nav a {
  color: var(--mf-text); font-size: .92rem; font-weight: 600;
  padding: .35rem .15rem; white-space: nowrap;
  border-bottom: 2px solid transparent;
}
.mf-nav a:hover { color: var(--mf-primary); border-bottom-color: var(--mf-primary); }
.mf-topbar__cta {
  display: inline-flex; align-items: center; justify-content: center; gap: .45rem;
  flex-shrink: 0; padding: .62rem 1.25rem; border-radius: var(--mf-radius);
  background: var(--mf-primary); color: var(--mf-on-primary) !important;
  font-weight: 700; font-size: .88rem; white-space: nowrap;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
}
.mf-topbar__cta:hover { filter: brightness(1.08); }

/* Bandă orizontală de categorii (când site-ul are mai mult de 6 secțiuni de meniu) */
.mf-subnav {
  background: var(--mf-surface);
  border-bottom: 1px solid var(--mf-border);
  padding-block: .6rem;
}
.mf-subnav__list {
  display: flex; align-items: center; gap: .5rem;
  overflow-x: auto; scrollbar-width: thin;
}
.mf-subnav__pill {
  display: inline-flex; align-items: center; white-space: nowrap;
  padding: .38rem .85rem; border-radius: 999px;
  background: var(--mf-bg); color: var(--mf-text) !important;
  border: 1px solid var(--mf-border);
  font-size: .84rem; font-weight: 600;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.mf-subnav__pill:hover {
  background: var(--mf-primary); color: var(--mf-on-primary) !important;
  border-color: var(--mf-primary);
}

/* Studio Split Hero — aliniat perfect la grila paginii, fără fotografii tăiate sau întinse */
.mf-hero {
  position: relative;
  padding-block: 4.25rem 5.25rem;
  background:
    radial-gradient(ellipse 70% 80% at 85% 20%, color-mix(in srgb, var(--mf-primary) 18%, transparent), transparent 65%),
    linear-gradient(180deg, #13161d 0%, #191d26 100%);
  color: #f8fafc;
  border-bottom: 1px solid var(--mf-border);
  overflow: hidden;
}
.mf-hero__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, .88fr);
  gap: 3rem;
  align-items: center;
}
.mf-hero__grid--single {
  grid-template-columns: minmax(0, 48rem);
}
.mf-hero__eyebrow {
  display: inline-block; margin-bottom: .9rem;
  padding: .28rem .7rem; border-radius: 999px;
  background: color-mix(in srgb, var(--mf-primary) 22%, rgba(255, 255, 255, 0.06));
  border: 1px solid color-mix(in srgb, var(--mf-primary) 45%, transparent);
  font-family: var(--mf-font-utility); font-size: .75rem; font-weight: 700;
  text-transform: uppercase; letter-spacing: .1em;
  color: #fca5a5;
}
.mf-hero h1 {
  color: #ffffff !important;
  font-size: clamp(2.15rem, 4.2vw, 3.35rem);
  line-height: 1.08;
  margin-bottom: 1.1rem;
}
.mf-hero p {
  color: rgba(241, 245, 249, 0.86) !important;
  font-size: 1.1rem; line-height: 1.65; max-width: 54ch;
}
.mf-hero__media {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: calc(var(--mf-radius) + 4px);
  padding: .65rem;
  box-shadow: 0 24px 54px rgba(0, 0, 0, 0.42);
}
.mf-hero__media img {
  width: 100%; height: auto; max-height: 420px;
  object-fit: contain; display: block; margin-inline: auto;
  border-radius: var(--mf-radius);
}

/* Bandă de informații verificate (Ofertă, Telefon, Program, Livrare) */
.mf-facts-wrap { position: relative; z-index: 5; margin-top: -2.5rem; margin-bottom: 1.5rem; }
.mf-facts {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem;
}
.mf-fact {
  background: ${isDark ? 'var(--mf-surface)' : '#ffffff'};
  border: 1px solid var(--mf-border);
  border-top: 3px solid var(--mf-primary); border-radius: var(--mf-radius);
  padding: 1.2rem 1.35rem;
  box-shadow: 0 14px 30px rgba(0, 0, 0, ${isDark ? '0.35' : '0.07'});
}
.mf-fact__label {
  display: block; font-family: var(--mf-font-utility); font-size: .72rem; font-weight: 700;
  text-transform: uppercase; letter-spacing: .1em; color: var(--mf-primary); margin-bottom: .4rem;
}
.mf-fact__value { font-weight: 700; font-size: .96rem; color: var(--mf-text); line-height: 1.45; }
.mf-fact__value a { color: var(--mf-text); text-decoration: none; }
.mf-fact__value a:hover { color: var(--mf-primary); }

/* Secțiuni, galerii și carduri — fără imagini tăiate sau distorsionate */
.mf-section { padding-block: var(--mf-section-space); border-bottom: 1px solid var(--mf-border); }
.mf-section__content, .mf-section__items { display: grid; gap: var(--mf-gap); min-width: 0; }
.mf-section__content > *, .mf-item { min-width: 0; }
.mf-section__intro { max-width: 64ch; }
.mf-section--split .mf-section__content { grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); align-items: center; gap: 2.5rem; }
.mf-section--split .mf-section__items { grid-column: 1 / -1; }
.mf-section--grid .mf-section__items { grid-template-columns: repeat(var(--mf-columns, 3), minmax(0, 1fr)); }
.mf-section--editorial .mf-section__content { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); align-items: start; gap: 2.5rem; }
.mf-section--editorial .mf-section__intro { position: sticky; top: 2rem; }
.mf-section--editorial .mf-section__media, .mf-section--editorial .mf-section__body, .mf-section--editorial .mf-section__items { grid-column: 2; }

/* Galerie foto proporționată corect (fără crop și fără întindere pe tot ecranul) */
.mf-section__media {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 1.25rem;
  align-items: start;
}
.mf-section__media--single {
  grid-template-columns: minmax(0, 640px);
}
.mf-media-frame {
  background: ${isDark ? 'rgba(255, 255, 255, 0.03)' : 'var(--mf-surface)'};
  border: 1px solid var(--mf-border);
  border-radius: var(--mf-radius);
  padding: .5rem;
  overflow: hidden;
  display: flex; align-items: center; justify-content: center;
}
.mf-media-frame img {
  width: auto; max-width: 100%; height: auto; max-height: 320px;
  object-fit: contain; display: block; margin-inline: auto;
  border-radius: calc(var(--mf-radius) - 3px);
}

.mf-item {
  display: flex; flex-direction: column; justify-content: space-between; gap: .85rem;
  padding: 1.35rem;
  background: ${isDark ? 'var(--mf-surface)' : '#ffffff'};
  border: 1px solid var(--mf-border); border-radius: var(--mf-radius);
  box-shadow: 0 4px 14px rgba(0, 0, 0, ${isDark ? '0.2' : '0.04'});
  transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease;
}
.mf-item:hover { transform: translateY(-3px); border-color: var(--mf-primary); box-shadow: 0 14px 28px rgba(0, 0, 0, ${isDark ? '0.32' : '0.09'}); }
.mf-item .mf-media-frame { margin-bottom: .75rem; padding: .35rem; }
.mf-item .mf-media-frame img { max-height: 220px; }
.mf-price, .mf-label { font-family: var(--mf-font-utility); }
.mf-price { display: inline-block; align-self: flex-start; padding: .25rem .65rem; border-radius: 6px; background: color-mix(in srgb, var(--mf-primary) 14%, transparent); color: var(--mf-primary); font-weight: 700; font-size: .9rem; }

.mf-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .85rem; margin-block-start: 1.4rem; }
.mf-item .mf-actions { margin-block-start: .5rem; }
.mf-page .mf-button {
  display: inline-flex; align-items: center; justify-content: center; gap: .45rem;
  padding: .78rem 1.45rem; border: 2px solid var(--mf-primary); border-radius: var(--mf-radius);
  color: var(--mf-on-primary) !important; background: var(--mf-primary);
  font-weight: 700; font-size: .94rem; text-decoration: none;
  transition: filter .15s ease, transform .15s ease;
}
.mf-page .mf-button:hover { filter: brightness(1.08); transform: translateY(-1px); }
.mf-page .mf-button--secondary {
  background: transparent; color: var(--mf-text) !important; border-color: var(--mf-border);
}
.mf-hero .mf-button--secondary {
  color: #ffffff !important; border-color: rgba(255, 255, 255, 0.4); background: rgba(255, 255, 255, 0.08);
}
.mf-page .mf-button--secondary:hover { border-color: var(--mf-primary); color: var(--mf-primary) !important; }

/* Element distinctiv Signature */
.mf-signature { background: var(--mf-surface); }
.mf-signature__box {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1.5rem;
  padding: 2rem 2.25rem; border-radius: var(--mf-radius);
  border: 1px solid var(--mf-border); border-left: 5px solid var(--mf-primary);
  background: ${isDark ? 'var(--mf-bg)' : '#ffffff'};
}
.mf-signature__highlight {
  font-family: var(--mf-font-utility); font-weight: 700; font-size: .92rem;
  padding: .5rem .9rem; border-radius: 6px;
  background: color-mix(in srgb, var(--mf-primary) 14%, transparent); color: var(--mf-primary);
}

/* Footer structurat */
.mf-footer { padding-block: 3rem; background: ${isDark ? '#0a0c10' : 'var(--mf-surface)'}; border-top: 1px solid var(--mf-border); }
.mf-footer__inner { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 2rem; }
.mf-footer__links { display: flex; flex-wrap: wrap; gap: .6rem 1.35rem; }
.mf-footer__links a { color: var(--mf-muted); font-size: .88rem; }
.mf-footer__links a:hover { color: var(--mf-primary); }

${spec.design.customCss || ''}

/* Protecție anti-crop și anti-suprapunere peste CSS-ul generat de AI */
.mf-page .mf-media-frame img,
.mf-page .mf-hero__media img {
  object-fit: contain !important;
  height: auto !important;
  aspect-ratio: auto !important;
}
.mf-page .mf-topbar {
  position: relative !important;
  top: 0 !important;
}
.mf-page .mf-hero {
  margin-top: 0 !important;
}

@media (max-width: 920px) {
  .mf-topbar__inner { flex-wrap: wrap; }
  .mf-nav { order: 3; flex-basis: 100%; justify-content: flex-start; overflow-x: auto; padding-top: .35rem; }
  .mf-hero { padding-block: 3rem 4rem; }
  .mf-hero__grid { grid-template-columns: minmax(0, 1fr); gap: 2rem; }
  .mf-facts-wrap { margin-top: -1.5rem; }
  .mf-section--split .mf-section__content,
  .mf-section--editorial .mf-section__content,
  .mf-section--grid .mf-section__items { grid-template-columns: minmax(0, 1fr); }
  .mf-section--editorial .mf-section__intro { position: static; }
  .mf-section--editorial .mf-section__media,
  .mf-section--editorial .mf-section__body,
  .mf-section--editorial .mf-section__items { grid-column: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .mf-page *, .mf-page *::before, .mf-page *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;
}

export function renderDesignHtml({ siteName, cleanPageUrl, spec, assets = [], includeSwitcher = true }) {
  const framedImages = (items) =>
    list(items)
      .map(
        (item) =>
          `<figure class="mf-media-frame" style="margin:0;"><img src="${escape(item.url)}" alt="${escape(item.alt || '')}" loading="lazy"></figure>`,
      )
      .join('');
  const plainImages = (items) =>
    list(items)
      .map((item) => `<img src="${escape(item.url)}" alt="${escape(item.alt || '')}" loading="lazy">`)
      .join('');
  const actions = (items) =>
    list(items).length
      ? `<div class="mf-actions">${items
          .map(
            (item, idx) =>
              `<a class="mf-button${idx > 0 ? ' mf-button--secondary' : ''}" href="${escape(item.href)}">${escape(item.label)}</a>`,
          )
          .join('')}</div>`
      : '';

  const logo = list(assets).find((asset) => asset.role === 'logo');
  const heroSection = spec.sections[0] || {};
  const remainingSections = spec.sections.slice(1);
  const heroPhoto =
    spec.heroImage ||
    heroSection.assets?.[0] ||
    list(assets).find((a) => a.role === 'content_image') ||
    null;

  const allNavItems = list(spec.navigation?.items);
  const primaryNavItems = allNavItems.slice(0, 6);
  const hasSubnav = allNavItems.length > 6;

  const heroActions = list(heroSection.actions).length
    ? heroSection.actions
    : [
        ...(allNavItems[1]
          ? [{ label: `Vezi ${allNavItems[1].label}`, href: allNavItems[1].href }]
          : []),
        ...(spec.primaryPhone
          ? [{ label: `Sună: ${spec.primaryPhone}`, href: `tel:${normalizePhone(spec.primaryPhone)}` }]
          : []),
      ];

  const heroHtml = `<section id="${escape(heroSection.id || 'hero')}" class="mf-hero">
      <div class="mf-container">
        <div class="mf-hero__grid${heroPhoto?.url ? '' : ' mf-hero__grid--single'}">
          <div>
            ${heroSection.purpose ? `<span class="mf-hero__eyebrow">${escape(heroSection.purpose)}</span>` : ''}
            <h1>${escape(heroSection.heading || siteName)}</h1>
            ${heroSection.body ? `<p>${escape(heroSection.body)}</p>` : ''}
            ${actions(heroActions)}
          </div>
          ${
            heroPhoto?.url
              ? `<div class="mf-hero__media"><img src="${escape(heroPhoto.url)}" alt="${escape(heroPhoto.alt || siteName)}"></div>`
              : ''
          }
        </div>
      </div>
    </section>`;

  const factsHtml = list(spec.keyFacts).length
    ? `<div class="mf-facts-wrap"><div class="mf-container"><div class="mf-facts">${spec.keyFacts
        .map((fact) => {
          const isPhoneLink = fact.href && /^tel:/i.test(fact.href);
          return `<div class="mf-fact"><span class="mf-fact__label">${escape(fact.label)}</span><div class="mf-fact__value">${
            isPhoneLink
              ? `<a href="${escape(fact.href)}">${escape(fact.value)}</a>`
              : escape(fact.value)
          }</div></div>`;
        })
        .join('')}</div></div></div>`
    : '';

  const sectionsToRender = [
    ...(list(heroSection.items).length
      ? [
          {
            id: `${heroSection.id || 'hero'}-items`,
            type: 'highlights',
            heading: '',
            body: '',
            items: heroSection.items,
            actions: [],
            assets: [],
            layout: { variant: 'grid', columns: Math.min(3, heroSection.items.length) },
          },
        ]
      : []),
    ...remainingSections,
  ];

  const sectionHtml = sectionsToRender
    .map((section) => {
      const editorial = section.layout?.variant === 'editorial';
      const sectionAssets = list(section.assets).filter((a) => a.url !== heroPhoto?.url);
      return `<section id="${escape(section.id)}" class="mf-section mf-section--${escape(section.layout?.variant || 'stack')}" data-section-type="${escape(section.type)}" style="--mf-columns: ${section.layout?.columns || 3}">
      <div class="mf-container mf-section__content">
        ${
          section.heading || (section.body && !editorial) || list(section.actions).length
            ? `<div class="mf-section__intro">${section.heading ? `<h2>${escape(section.heading)}</h2>` : ''}${section.body && !editorial ? `<p>${escape(section.body)}</p>` : ''}${actions(section.actions)}</div>`
            : ''
        }
        ${editorial && section.body ? `<div class="mf-section__body"><p>${escape(section.body)}</p></div>` : ''}
        ${
          sectionAssets.length
            ? `<div class="mf-section__media${sectionAssets.length === 1 ? ' mf-section__media--single' : ''}">${framedImages(sectionAssets)}</div>`
            : ''
        }
        ${
          list(section.items).length
            ? `<div class="mf-section__items">${section.items
                .map(
                  (item) =>
                    `<article class="mf-item"><div>${framedImages(item.assets)}${item.heading ? `<h3>${escape(item.heading)}</h3>` : ''}${item.body ? `<p>${escape(item.body)}</p>` : ''}${item.price ? `<p class="mf-price">${escape(item.price)}</p>` : ''}</div>${actions(item.actions)}</article>`,
                )
                .join('')}</div>`
            : ''
        }
      </div>
    </section>`;
    })
    .join('\n');

  const topbarCta = spec.primaryPhone
    ? `<a class="mf-topbar__cta" href="tel:${escape(normalizePhone(spec.primaryPhone))}">Sună: ${escape(spec.primaryPhone)}</a>`
    : heroActions[0]
      ? `<a class="mf-topbar__cta" href="${escape(heroActions[0].href)}">${escape(heroActions[0].label)}</a>`
      : '';

  const signature = spec.designPlan?.signatureElement;
  const footerLinks = list(spec.navigation?.footerItems);

  return `${
    includeSwitcher
      ? `<div class="mf-FloatingBar"><div class="mf-FloatingBar__meta"><span class="mf-FloatingBar__tag">MarketFixer</span><span class="mf-FloatingBar__model">${escape(spec.provider || 'AI Redesign')}</span></div><div class="mf-FloatingBar__actions"><button type="button" id="mf-btn-redesigned" class="mf-FloatingBar__btn--active" aria-pressed="true">Updated design</button><button type="button" id="mf-btn-original" aria-pressed="false">Original site</button></div></div>`
      : ''
  }
  <div ${includeSwitcher ? 'id="mf-ai-showcase" ' : ''}class="mf-page">
    <header class="mf-topbar">
      <div class="mf-container mf-topbar__inner">
        <a class="mf-brand" href="${escape(cleanPageUrl)}">${logo ? plainImages([logo]) : ''}<span>${escape(siteName)}</span></a>
        <nav class="mf-nav" aria-label="Main navigation">${primaryNavItems
          .map((item) => `<a href="${escape(item.href)}">${escape(item.label)}</a>`)
          .join('')}</nav>
        ${topbarCta}
      </div>
    </header>
    ${
      hasSubnav
        ? `<div class="mf-subnav" role="navigation" aria-label="All categories"><div class="mf-container"><div class="mf-subnav__list">${allNavItems
            .map((item) => `<a class="mf-subnav__pill" href="${escape(item.href)}">${escape(item.label)}</a>`)
            .join('')}</div></div></div>`
        : ''
    }
    <main>
      ${heroHtml}
      ${factsHtml}
      ${sectionHtml}
      ${
        signature?.title
          ? `<aside class="mf-section mf-signature"><div class="mf-container"><div class="mf-signature__box"><div>${signature.label ? `<p class="mf-label">${escape(signature.label)}</p>` : ''}<h2>${escape(signature.title)}</h2>${signature.description ? `<p>${escape(signature.description)}</p>` : ''}</div><div>${signature.highlightValue ? `<p class="mf-signature__highlight">${escape(signature.highlightValue)}</p>` : ''}${signature.actionHref ? actions([{ href: signature.actionHref, label: signature.actionLabel || 'Detalii' }]) : ''}</div></div></div></aside>`
          : ''
      }
    </main>
    <footer class="mf-footer">
      <div class="mf-container mf-footer__inner">
        <div>
          <a class="mf-brand" href="${escape(cleanPageUrl)}">${escape(siteName)}</a>
          ${spec.primaryPhone ? `<p style="margin-top:.5rem;">Telefon: <a href="tel:${escape(normalizePhone(spec.primaryPhone))}">${escape(spec.primaryPhone)}</a></p>` : ''}
        </div>
        ${
          footerLinks.length
            ? `<nav class="mf-footer__links" aria-label="Secondary links">${footerLinks
                .map((item) => `<a href="${escape(item.href)}">${escape(item.label)}</a>`)
                .join('')}</nav>`
            : ''
        }
      </div>
    </footer>
  </div>`;
}

// Produce JSX from the same rendered tree so exported React and HTML stay aligned.
export function htmlToJsx(html) {
  const $ = cheerio.load(html, {}, false);
  const convert = (node) => {
    if (node.type === 'text') return `{${JSON.stringify(node.data)}}`;
    if (node.type !== 'tag') return '';
    const attrs = Object.entries(node.attribs || {})
      .map(([key, value]) => {
        if (key === 'style')
          return `style={${JSON.stringify(
            Object.fromEntries(
              value
                .split(';')
                .filter((part) => part.includes(':'))
                .map((part) => {
                  const pos = part.indexOf(':');
                  return [
                    part.slice(0, pos).trim().replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()),
                    part.slice(pos + 1).trim(),
                  ];
                }),
            ),
          )}}`;
        return `${key === 'class' ? 'className' : key}={${JSON.stringify(value)}}`;
      })
      .join(' ');
    const start = `<${node.name}${attrs ? ` ${attrs}` : ''}`;
    if (['img', 'br', 'hr', 'input'].includes(node.name)) return `${start} />`;
    return `${start}>${(node.children || []).map(convert).join('')}</${node.name}>`;
  };
  return $.root().contents().toArray().map(convert).join('');
}
