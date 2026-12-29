# Revenue-First Operating Rule (`AGENTS.md`)

**North Star Metric:** Real net revenue (`$ > 0`), active Apify users (`totalUsers7Days` / `totalUsers30Days`), paid PPE runs, and verified affiliate clicks/conversions.

## Hard Bans
- **NEVER** spend a monitoring or improvement cycle on internal `revenue-engine-lab` refactors, telemetry polish, or lint cleanup unless CI, a live Apify Actor, or the Web Calculator is broken or directly blocking revenue.
- **NEVER** bypass CAPTCHA, 2FA, KYC, T&C, or banking/payment flows.
- **NEVER** fabricate accounts, reviews, spam, or artificial traffic/runs.
- **NEVER** print, log, or commit API tokens, cookies, or credentials.

## Mandatory Priority Order
1. **Fix revenue-blocking outages** (failing CI, HTTP non-200, Store notices, pricing regressions, zero builds).
2. **Increase Apify Store conversion & ranking** (categories, `seoTitle`, `seoDescription`, `inputSchema` `prefill`, high-converting README with pricing comparisons, verified sample output, MCP/API snippets, and FAQs on the highest-gap Actors first: `apify-b2b-contact-enricher`, `apify-mcp-site-intel`, `apify-shopify-woo-scraper`, `apify-ats-jobs-scraper`, `apify-ssl-broken-link-auditor`).
3. **Grow legitimate external organic distribution** (cross-links with `?fpr=x69q1l`, GitHub SEO/topics/profile showcase, curated MCP directories following their `CONTRIBUTING.md`, deep-linked calculator pages).
4. **Optimize monetization & conversion** (replace placeholder affiliate URLs once verified links exist, add contextual CTAs matching user intent, tune PPE pricing only after real usage data accumulates).

## Full Autonomous Ship-to-Production Authority
The owner has granted full standing authority to execute end-to-end across all 7 repos (`giangj/*`) and logged-in personal tools (GitHub CLI + Apify Console via `browsermcp-auth`).

- **Ship to live production — NEVER leave green PRs unmerged waiting for manual approval.**
- After `npm test`, `npm run build`, and GitHub CI pass:
  - Auto-merge PRs via `gh pr merge --squash --delete-branch` (or push verified changes to `main`), then run `git pull --rebase` on `main`.
  - Whenever any Apify Actor repo (`apify-*`) changes on `main`, immediately trigger **Build & start** on Apify Console via `browsermcp-auth` and verify the new build version via Apify public API (`https://api.apify.com/v2/acts/maroon_jumpstart~<slug>`).
  - Whenever `ai-stack-calc-web` changes on `main`, verify `CI & Deploy GitHub Pages` succeeds and HTTP 200 on `/`, `/llms.txt`, `/robots.txt`, and `/sitemap.xml`.
- **Only escalate to the user** when strictly blocked by hard boundaries: CAPTCHA/Turnstile, 2FA/login wall, KYC, T&C, or banking/payment flows.

## Cycle Checklist
- Before shipping, verify the change directly improves uptime, discoverability, user activation, or conversion to `$ > 0`.
- Leave all local workspace repositories on `main` with a clean working tree (`git status --short` empty).
