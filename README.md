# MarketFixer

**MarketFixer** is an AI-powered website auditing and automated UI/UX redesign platform. Enter any public website URL to run a multi-page technical, SEO, accessibility, UX, content, and AI-search (GEO) audit—and generate a redesigned, remediated version of the site backed strictly by real extracted content.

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

MarketFixer is **model-agnostic** (Bring Your Own Key) and works out of the box with **OpenRouter**, **Google Gemini**, or **OpenAI**:

> **Note on Redesign Quality & Speed:** The visual quality, layout creativity, and generation speed of the redesigned website depend directly on the LLM model you configure.
> - **Free tier (`$0`):** Works immediately with OpenRouter's free models (`openrouter/free` or active `:free` models), though free endpoints may be slower or route to smaller models.
> - **Recommended stronger models:** For studio-grade visual redesigns and faster responses, configure a stronger model in `.env` such as:
>   - `anthropic/claude-sonnet-4` (best overall for frontend design & CSS craft)
>   - `moonshotai/kimi-k2` (strong frontend aesthetics at very low cost)
>   - `google/gemini-2.5-pro` or `openai/gpt-4.1`

## Getting Started

### 1. Configure Environment Variables

Copy `.env.example` to `.env` and add your API key:

```bash
cp .env.example .env
```

Edit `.env` and set `OPENROUTER_API_KEY` (get a key at [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys)) and your preferred `OPENROUTER_MODEL`:

```env
OPENROUTER_API_KEY=sk-or-v1-...
OPENROUTER_MODEL=openrouter/free
PORT=4000
```

*(If using `:free` models on OpenRouter, enable free model endpoints in [openrouter.ai/settings/privacy](https://openrouter.ai/settings/privacy).)*

### 2. Run with Docker (Recommended — includes Chromium & Lighthouse)

```bash
docker compose up -d --build
```

Open [http://localhost:4000](http://localhost:4000).

### 3. Run Locally with Node.js (Node 22+)

```bash
npm install --prefix backend
npm install --prefix frontend
npm run dev
```

## Project Structure

```text
MarketFixer/
├── backend/
│   ├── src/
│   │   ├── ai/            # LLM client (OpenRouter, Gemini, OpenAI + Vision OCR)
│   │   ├── analyzers/     # SEO, Technical, Accessibility, UX, Content, AI Search, Lighthouse, SerpApi
│   │   ├── crawler/       # Safe public crawler with SSRF protection
│   │   ├── remediator/    # AI UX Redesign engine, color/contrast utils, HTML/CSS/JSX generator
│   │   ├── skills/        # Design skills (frontend-design/SKILL.md)
│   │   └── routes/        # REST API (/api/scans, /report, /remediate, /fixes/preview)
│   └── public/            # Built frontend assets served by Express
├── frontend/              # React + Vite frontend
├── docker-compose.yml
└── .env.example
```
