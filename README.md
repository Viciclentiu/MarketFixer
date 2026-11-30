# MarketFixer

## About

MarketFixer is a web app that audits a public website and tells you how to make its online presence more relevant. Enter a URL and it crawls the site, then analyzes SEO, accessibility, UX, content, technical health and AI-search readiness. You get scores, prioritized findings with evidence, comparisons with previous scans of the same site, CSV performance data analysis, and suggested fixes you can preview and download.

**Live demo:** https://marketfixer.vercel.app/

**Stack:** React + Vite + SCSS (frontend), Node.js + Express + SQLite (backend), Lighthouse, axe-core, cheerio.

## How to run

Requires Node.js >= 22.13.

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

Optional: create a `.env` file in the repo root to enable extra features: `GEMINI_API_KEY` or `OPENAI_API_KEY` (AI-based content analysis and fixes) and `SERPAPI_KEY`. Lighthouse runs by default and needs Chrome installed (set `CHROME_PATH` if it isn't found, or `LIGHTHOUSE_ENABLED=false` to skip it).

To run the backend tests: `npm --prefix backend test`.

## Motivation

MarketFixer was built in a 12-hour hackathon at ASE, hosted by Adobe, by a team of four. The idea came from a simple observation: many small businesses have a website but have no idea why it doesn't show up in search results, feels slow or is hard to use, and professional audit tools are either expensive or too technical for them.

We wanted a tool that takes one URL and turns it into a clear, prioritized list of things to fix. With only 12 hours, we agreed on the interfaces between the crawler, the analysis engine and the frontend early (see `shared/CONTRACTS.md`), so everyone could work in parallel. The project was a good exercise in how browsers and search engines "see" a page, and in shipping a working product under a tight deadline.
