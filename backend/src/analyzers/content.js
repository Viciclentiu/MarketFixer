// Content analysis rules: readability (sentence length), long paragraphs,
// thin content, duplicate text blocks across pages, and generic marketing clichés.
import { extractText, finding, fold, htmlPages, load, normalizeSpace, truncate, words } from './utils.js';

export const MIN_WORD_COUNT = 250;
export const MAX_AVG_SENTENCE_WORDS = 25;
export const MAX_PARAGRAPH_WORDS = 120;
export const MIN_DUPLICATE_BLOCK_WORDS = 15;

const C = 'content';

const GENERIC_PHRASES = [
  'solutii inovatoare',
  'solutii personalizate',
  'solutii la cheie',
  'lider pe piata',
  'lideri pe piata',
  'lider de piata',
  'calitate superioara',
  'cea mai inalta calitate',
  'cel mai bun raport calitate-pret',
  'raport calitate pret imbatabil',
  'servicii complete',
  'gama completa de servicii',
  'echipa tanara si dinamica',
  'echipa de profesionisti',
  'profesionalism si seriozitate',
  'seriozitate si promptitudine',
  'orientat catre client',
  'orientati catre client',
  'satisfactia clientilor nostri',
  'experienta vasta in domeniu',
  'pasiune pentru excelenta',
  'standarde inalte de calitate',
  'innovative solutions',
  'market leader',
  'highest quality',
  'customer satisfaction',
];

function splitSentences(text) {
  return String(text ?? '')
    .split(/(?:[.!?…]+|\n+)(?:\s+|$)/u)
    .map((s) => normalizeSpace(s))
    .filter((s) => words(s).length >= 3);
}

export function run(crawlResult) {
  const pages = htmlPages(crawlResult);
  const findings = [];
  const blockMap = new Map();

  for (const page of pages) {
    const $ = load(page);
    const url = page.url;

    const mainText = extractText($, { main: true });
    const fullText = mainText || extractText($, { main: false });
    const pageWords = words(fullText);
    const wordCount = pageWords.length;

    // ---- 1. Thin content (< 250 words)
    if (wordCount < MIN_WORD_COUNT) {
      findings.push(finding({
        ruleId: 'content.thin_content',
        category: C,
        severity: wordCount < 100 ? 'high' : 'medium',
        pageUrl: url,
        title: 'Insufficient content on page (thin content)',
        evidence: {
          summary: `Page contains only ${wordCount} words in the main content area`,
          snippet: truncate(fullText, 240),
          value: wordCount,
          expected: `at least ${MIN_WORD_COUNT} words`,
        },
        whyItMatters: 'Pages with very little text provide limited value to visitors and struggle to rank in search engines.',
        recommendation: 'Expand the page with concrete details: what problem you solve, how the service/product works, FAQs, and real examples.',
        effort: 'medium',
      }));
    }

    // ---- 2. Readability: long sentences (> 25 words on average)
    const sentences = splitSentences(fullText);
    if (sentences.length >= 2) {
      const sentenceWordCounts = sentences.map((s) => words(s).length);
      const totalSentenceWords = sentenceWordCounts.reduce((a, b) => a + b, 0);
      const avgWords = Math.round((totalSentenceWords / sentences.length) * 10) / 10;

      if (avgWords > MAX_AVG_SENTENCE_WORDS) {
        let longestIdx = 0;
        for (let i = 1; i < sentenceWordCounts.length; i++) {
          if (sentenceWordCounts[i] > sentenceWordCounts[longestIdx]) longestIdx = i;
        }
        findings.push(finding({
          ruleId: 'content.readability.long_sentences',
          category: C,
          severity: avgWords > 35 ? 'medium' : 'low',
          pageUrl: url,
          title: 'Very long sentences that are hard to follow',
          evidence: {
            summary: `Average sentence length is ${avgWords} words (longest sentence has ${sentenceWordCounts[longestIdx]} words)`,
            snippet: truncate(sentences[longestIdx], 280),
            value: avgWords,
            expected: `average under ${MAX_AVG_SENTENCE_WORDS} words per sentence`,
          },
          whyItMatters: 'Long, nested sentences tire readers—especially on mobile screens—and reduce message retention.',
          recommendation: 'Split long sentences into 2–3 shorter sentences (15–20 words) expressing one clear idea each.',
          effort: 'low',
        }));
      }
    }

    // ---- 3. Long paragraphs (> 120 words)
    const longParagraphs = [];
    $('p').each((_, el) => {
      const text = normalizeSpace($(el).text());
      const wc = words(text).length;
      if (wc > MAX_PARAGRAPH_WORDS) {
        longParagraphs.push({ text, wc });
      }
    });
    if (longParagraphs.length > 0) {
      longParagraphs.sort((a, b) => b.wc - a.wc);
      const worst = longParagraphs[0];
      findings.push(finding({
        ruleId: 'content.paragraphs.too_long',
        category: C,
        severity: 'low',
        pageUrl: url,
        title: 'Overly long paragraphs ("walls of text")',
        evidence: {
          summary: `${longParagraphs.length} paragraph(s) exceed ${MAX_PARAGRAPH_WORDS} words (longest has ${worst.wc} words)`,
          snippet: truncate(worst.text, 280),
          value: worst.wc,
          expected: `maximum ${MAX_PARAGRAPH_WORDS} words per paragraph`,
        },
        whyItMatters: 'Dense blocks of text discourage reading on the web, where visitors scan rather than read word-for-word.',
        recommendation: 'Break long paragraphs into 3–5 line blocks and add subheadings (<h2>/<h3>) and bulleted lists (<ul>).',
        effort: 'low',
      }));
    }

    // ---- 4. Collect blocks for cross-page duplicate detection
    $('main p, article p, section p, body p').each((_, el) => {
      if ($(el).closest('nav, header, footer, [role="navigation"], [role="contentinfo"]').length) return;
      const raw = normalizeSpace($(el).text());
      const wc = words(raw).length;
      if (wc < MIN_DUPLICATE_BLOCK_WORDS) return;
      const key = fold(raw);
      if (!blockMap.has(key)) {
        blockMap.set(key, { raw, pages: new Set() });
      }
      blockMap.get(key).pages.add(url);
    });

    // ---- 5. Generic phrases / clichés
    const foldedPage = fold(fullText);
    const matchedPhrases = GENERIC_PHRASES.filter((phrase) => foldedPage.includes(phrase));
    if (matchedPhrases.length > 0) {
      const list = matchedPhrases.slice(0, 5).map((p) => `"${p}"`).join(', ');
      findings.push(finding({
        ruleId: 'content.generic_phrases',
        category: C,
        severity: matchedPhrases.length >= 3 ? 'medium' : 'low',
        pageUrl: url,
        title: 'Generic marketing phrases and clichés without proof',
        evidence: {
          summary: `Found ${matchedPhrases.length} generic phrase(s) on the page: ${list}`,
          snippet: list,
          value: matchedPhrases.length,
          expected: 'concrete claims backed by numbers, examples, or certifications',
        },
        whyItMatters: 'Phrases like "highest quality" or "innovative solutions" appear on thousands of sites and fail to differentiate your offer.',
        recommendation: 'Replace clichés with verifiable facts: projects delivered, guaranteed response time, years in business, warranty, or case studies.',
        effort: 'low',
      }));
    }
  }

  // ---- Duplicate text blocks across pages
  for (const [key, { raw, pages: pageSet }] of blockMap.entries()) {
    const affected = [...pageSet];
    if (affected.length < 2) continue;
    findings.push(finding({
      ruleId: 'content.duplicate_blocks',
      category: C,
      severity: affected.length >= 3 ? 'medium' : 'low',
      pageUrl: null,
      detail: key.slice(0, 80),
      affectedPages: affected,
      title: 'Identical text block repeated across multiple pages',
      evidence: {
        summary: `The exact same paragraph appears on ${affected.length} pages`,
        snippet: truncate(raw, 280),
        value: affected.length,
        expected: 'original content tailored to each page',
      },
      whyItMatters: 'Repeating the same paragraphs across multiple pages lowers perceived content quality and dilutes page-level SEO relevance.',
      recommendation: 'Keep the paragraph on the most relevant page and rewrite or remove the duplicate copy on other pages.',
      effort: 'low',
    }));
  }

  return findings;
}
