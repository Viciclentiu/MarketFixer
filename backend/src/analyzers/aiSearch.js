// AI Search / GEO (Generative Engine Optimization) visibility rules:
// JSON-LD structured data (Schema.org), FAQ structure, and verifiable contact details.
import { extractText, finding, htmlPages, load, normalizeSpace, truncate } from './utils.js';

const C = 'ai_search';

const ENTITY_SCHEMA_RE = /^(Organization|Corporation|LocalBusiness|Store|Restaurant|MedicalBusiness|LegalService|ProfessionalService|EducationalOrganization|NGO)$/i;
const OFFER_SCHEMA_RE = /^(Product|Service|SoftwareApplication|Course|Offer)$/i;

function collectSchemaTypes(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectSchemaTypes(item, out);
    return out;
  }
  const t = node['@type'];
  if (typeof t === 'string') out.add(t);
  else if (Array.isArray(t)) {
    for (const item of t) if (typeof item === 'string') out.add(item);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectSchemaTypes(val, out);
  }
  return out;
}

export function run(crawlResult) {
  const pages = htmlPages(crawlResult);
  const findings = [];
  if (!pages.length) return findings;

  const siteSchemaTypes = new Set();
  let totalJsonLdScripts = 0;
  let hasFaqStructure = false;
  let hasTelLink = false;
  let hasMailtoLink = false;
  let hasAddressInfo = false;

  const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  const RO_PHONE_RE = /(?:\+?40|0)\s*(?:7\d{2}|2\d{2}|3\d{2})[\s.-]?\d{3}[\s.-]?\d{3}\b/;
  const ADDRESS_RE = /\b(?:str(?:ada|\.)?|bd(?:ul|\.)?|bulevardul|calea|sos(?:eaua|\.)?|piata|nr\.?\s*\d+|jud(?:etul|\.)?|sector\s*[1-6]|street|avenue|blvd)\b/i;

  for (const page of pages) {
    const $ = load(page);
    const url = page.url;

    // ---- 1. JSON-LD on page
    $('script[type="application/ld+json" i]').each((_, el) => {
      totalJsonLdScripts += 1;
      const raw = ($(el).html() || $(el).text() || '').trim();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        collectSchemaTypes(parsed, siteSchemaTypes);
      } catch (err) {
        findings.push(finding({
          ruleId: 'ai_search.jsonld.invalid',
          category: C,
          severity: 'medium',
          pageUrl: url,
          title: 'JSON-LD block (Schema.org) has a JSON syntax error',
          evidence: {
            summary: `Failed to parse application/ld+json script: ${truncate(err?.message || 'Invalid JSON', 100)}`,
            snippet: truncate(raw, 260),
            expected: 'valid JSON conforming to Schema.org',
          },
          whyItMatters: 'Search engines and AI assistants completely ignore JSON-LD blocks containing syntax errors.',
          recommendation: 'Validate the JSON-LD block with Google Rich Results Test and fix missing commas or unclosed quotes.',
          effort: 'low',
        }));
      }
    });

    // ---- 2. FAQ / Q&A structure
    const questionHeadings = $('h2, h3, h4, dt, summary').toArray().filter((el) => {
      const txt = normalizeSpace($(el).text());
      return txt.endsWith('?') && txt.length >= 10 && txt.length <= 180;
    });
    if (questionHeadings.length >= 2 || $('details summary').length >= 2) {
      hasFaqStructure = true;
    }

    // ---- 3. Contact details
    if ($('a[href^="tel:" i]').length > 0) hasTelLink = true;
    if ($('a[href^="mailto:" i]').length > 0) hasMailtoLink = true;

    const fullText = extractText($);
    if (RO_PHONE_RE.test(fullText)) hasTelLink = true;
    if (EMAIL_RE.test(fullText)) hasMailtoLink = true;
    if ($('address').length > 0 || ADDRESS_RE.test(fullText)) hasAddressInfo = true;
  }

  const allTypes = [...siteSchemaTypes];
  if (allTypes.some((t) => /^FAQPage$/i.test(t))) {
    hasFaqStructure = true;
  }

  // ---- Missing or incomplete JSON-LD
  if (totalJsonLdScripts === 0 || allTypes.length === 0) {
    findings.push(finding({
      ruleId: 'ai_search.jsonld.missing',
      category: C,
      severity: 'medium',
      pageUrl: null,
      title: 'Missing JSON-LD structured data (Schema.org)',
      evidence: {
        summary: `No valid <script type="application/ld+json"> block found across the ${pages.length} analyzed pages`,
        value: 0,
        expected: 'JSON-LD with Organization / LocalBusiness, Product / Service, or FAQPage',
      },
      whyItMatters: 'AI search engines (ChatGPT Search, Perplexity, Google AI Overviews) rely on Schema.org to extract business, service, pricing, and FAQ details unambiguously.',
      recommendation: 'Add <script type="application/ld+json"> blocks for Organization/LocalBusiness, Service/Product, and FAQPage on key pages.',
      effort: 'medium',
    }));
  } else {
    const hasEntity = allTypes.some((t) => ENTITY_SCHEMA_RE.test(t));
    const hasOffer = allTypes.some((t) => OFFER_SCHEMA_RE.test(t));
    if (!hasEntity) {
      findings.push(finding({
        ruleId: 'ai_search.jsonld.organization_missing',
        category: C,
        severity: 'low',
        pageUrl: null,
        title: 'Missing Organization / LocalBusiness schema in JSON-LD',
        evidence: {
          summary: `Found Schema.org types: ${allTypes.join(', ')}; Organization or LocalBusiness is missing`,
          value: allTypes.join(', '),
          expected: 'Organization or LocalBusiness with name, url, logo, telephone, address',
        },
        whyItMatters: 'Without Organization/LocalBusiness schema, search engines and AI assistants cannot reliably connect the website to its legal entity and contact info.',
        recommendation: 'Add an Organization or LocalBusiness JSON-LD block on the homepage with business name, phone, address, and social links (sameAs).',
        effort: 'low',
      }));
    }
    if (!hasOffer && pages.length >= 2) {
      findings.push(finding({
        ruleId: 'ai_search.jsonld.offer_missing',
        category: C,
        severity: 'low',
        pageUrl: null,
        title: 'Missing Product / Service schema for offerings',
        evidence: {
          summary: `Found Schema.org types (${allTypes.join(', ')}), without Product or Service`,
          value: allTypes.join(', '),
          expected: 'Service or Product schema on offer pages',
        },
        whyItMatters: 'Structured markup for services or products helps AI assistants recommend your offering when users search for specific solutions.',
        recommendation: 'Add Service or Product schema to offering pages, including description, service area, and price range where applicable.',
        effort: 'medium',
      }));
    }
  }

  // ---- Missing FAQ structure
  if (!hasFaqStructure) {
    findings.push(finding({
      ruleId: 'ai_search.faq.missing',
      category: C,
      severity: 'low',
      pageUrl: null,
      title: 'Missing Frequently Asked Questions (FAQ) section',
      evidence: {
        summary: 'No FAQ section detected (question headings ending in "?", <details>/<summary> elements, or FAQPage schema)',
        expected: 'a clear FAQ section with direct answers on key pages',
      },
      whyItMatters: 'Users ask full questions in AI search engines and Google. Pages with clear Q&A pairs are cited far more frequently in AI-generated answers.',
      recommendation: 'Add a section with 4–6 real customer questions (ending in "?" inside <h3> or <summary>) and mark it up with FAQPage schema.',
      effort: 'low',
    }));
  }

  // ---- Incomplete contact details
  const missingContact = [];
  if (!hasTelLink) missingContact.push('phone');
  if (!hasMailtoLink) missingContact.push('email');
  if (!hasAddressInfo) missingContact.push('physical address');

  if (missingContact.length >= 2) {
    findings.push(finding({
      ruleId: 'ai_search.contact.incomplete',
      category: C,
      severity: missingContact.length === 3 ? 'high' : 'medium',
      pageUrl: null,
      title: 'Incomplete or hard-to-extract contact information',
      evidence: {
        summary: `Could not detect on analyzed pages: ${missingContact.join(', ')}`,
        value: missingContact.join(', '),
        expected: 'phone (tel: link), email (mailto: link), and address in footer or contact page',
      },
      whyItMatters: 'Complete contact details (NAP: Name, Address, Phone) are a major trust signal (E-E-A-T) for Google, AI assistants, and real customers.',
      recommendation: 'Display your phone number (<a href="tel:...">), email (<a href="mailto:...">), and physical address (<address>) in the footer and Contact page.',
      effort: 'low',
    }));
  }

  return findings;
}
