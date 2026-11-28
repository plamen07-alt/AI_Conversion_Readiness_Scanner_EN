# AI Search & Conversion Readiness Scanner (English Market MVP)

Zero-cost single-page web scanner + revenue upside estimator built for Vercel free tier.

## Structure
- `public/index.html` — Complete English-language UI (URL scanner, optional conversion upside calculator, 0-100 score breakdown, calm "Ways to solve this" blocks linking both free DIY steps and your Payhip toolkits, 3 copy-paste AI visibility prompts, and free diagnostic tool stack).
- `api/scan.js` — Serverless function checking `robots.txt` (AI search & training bots), `/llms.txt`, page HTML/JSON-LD Schema, and Google PageSpeed Insights Mobile API.
- `vercel.json` — Routes `/api/scan` to the serverless function and serves `public/index.html`.

## Deploy for $0
1. Push this folder to a GitHub repository.
2. Import the repository into Vercel (Free Hobby plan) and deploy.
3. Optional: add `PAGESPEED_API_KEY` in Vercel Environment Variables for higher daily Google PageSpeed quota.
