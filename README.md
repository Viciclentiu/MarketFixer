# MarketFixer

## About

MarketFixer is a web app that audits a public website and tells you how to make its online presence more relevant. Enter a URL and it crawls the site, then analyzes SEO, accessibility, UX, content, technical health, and AI-search (GEO) readiness. You get calibrated scores, prioritized findings with evidence, comparisons with previous scans of the same site, CSV performance data analysis, and an AI-powered redesigned & remediated version of the site you can preview live and download as a `.zip` package.

**Live demo:** https://marketfixer.vercel.app/

**Stack:** React + Vite + SCSS (frontend), Node.js + Express + SQLite (backend), Google Lighthouse, axe-core, cheerio, OpenRouter / Gemini / OpenAI.

## Key Features

- **Multi-Page Website Audit:** Crawls up to 50 pages and runs static rules, **axe-core** accessibility checks, **Google Lighthouse** (in real Chromium), AI messaging/content evaluation, and optional **SerpApi** Google Search visibility checks.
- **Evidence-Backed Scoring (0–100):** Balanced category scores across Overall, SEO, Accessibility, UX, Content, Technical, and AI Search.
- **AI UI/UX Redesign & Auto-Remediation Engine:**
  - Extracts real content, clean main navigation (separating legal/footer links), CSS background hero images, dominant brand colors, and optional OCR text from banner images.
  - Applies the modular [`frontend-design`](backend/src/skills/frontend-design/SKILL.md) design skill to generate a tailored color palette, Google Fonts pairing, responsive layout, fixed HTML, CSS, React components (`MarketFixerComponents.jsx`), `robots.txt`, `sitemap.xml`, and `Schema.org` JSON-LD.
  - Includes a live **Updated Design / Original Site** preview switcher and one-click `.zip` export.
- **Campaign Performance CSV Analyzer:** Upload marketing CSVs for statistically grounded group comparisons.
- **Scan History & Comparison:** Compare any two scans of the same URL to track resolved issues and score deltas.

## AI Model Selection & Redesign Quality

MarketFixer is **model-agnostic** (Bring Your Own Key) and works with **OpenRouter**, **Google Gemini**, or **OpenAI**:

> **Note on Redesign Quality & Speed:** The visual quality, layout creativity, and generation speed of the redesigned website depend directly on the LLM model you configure.
> - **Free tier (`$0`):** Works out of the box with OpenRouter's free models (`openrouter/free` or active `:free` models), though free endpoints may be slower or route to smaller models.
> - **Recommended stronger models:** For studio-grade visual redesigns and faster responses, configure a stronger model in `.env` such as:
>   - `anthropic/claude-sonnet-4` (best overall for frontend design & CSS craft)
>   - `moonshotai/kimi-k2` (strong frontend aesthetics at very low cost)
>   - `google/gemini-2.5-pro` or `openai/gpt-4.1`

## How to run

### 1. Configure Environment Variables (Optional)

Copy `.env.example` to `.env` in the repo root to enable AI-based content analysis, site redesign, and SerpApi checks:

```bash
cp .env.example .env
```

Supported keys:
- `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` (recommended; e.g. `openrouter/free`, `moonshotai/kimi-k2`, or `anthropic/claude-sonnet-4`)
- `GEMINI_API_KEY` or `OPENAI_API_KEY` (alternatives)
- `SERPAPI_KEY` (optional Google Search & People Also Ask checks)

*(If using `:free` models on OpenRouter, enable free model endpoints in [openrouter.ai/settings/privacy](https://openrouter.ai/settings/privacy). Lighthouse runs by default and needs Chrome installed — set `CHROME_PATH` if not found, or `LIGHTHOUSE_ENABLED=false` to skip it.)*

### 2. Run with Docker (Recommended — includes Chromium & Lighthouse)

```bash
docker compose up -d --build
```

Open [http://localhost:4000](http://localhost:4000).

### 3. Run Locally with Node.js (Node >= 22.13)

```bash
git clone https://github.com/Viciclentiu/MarketFixer.git
cd MarketFixer

# install dependencies
npm --prefix backend install
npm --prefix frontend install

# terminal 1: API on http://localhost:4000
npm run dev:backend

# terminal 2: frontend dev server
npm run dev:frontend
```

To run the backend tests: `npm --prefix backend test`.

## Motivation

MarketFixer was built in a 12-hour hackathon at ASE, hosted by Adobe, by a team of four. The idea came from a simple observation: many small businesses have a website but have no idea why it doesn't show up in search results, feels slow or is hard to use, and professional audit tools are either expensive or too technical for them.

We wanted a tool that takes one URL and turns it into a clear, prioritized list of things to fix—and goes one step further by generating a redesigned, remediated version of the site. With only 12 hours, we agreed on the interfaces between the crawler, the analysis engine, and the frontend early (see `shared/CONTRACTS.md`), so everyone could work in parallel. The project was a good exercise in how browsers and search engines "see" a page, and in shipping a working product under a tight deadline.
