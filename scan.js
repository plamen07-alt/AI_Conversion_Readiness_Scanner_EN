// Serverless Function: /api/scan.js (Node.js 18+ on Vercel — $0 cost)
// Fetches public robots.txt, llms.txt, homepage HTML, and Google PageSpeed Insights (no key required for basic tier, optional PAGESPEED_API_KEY env var).

const AI_SEARCH_BOTS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "PerplexityBot",
  "Google-Extended",
  "GPTBot",
  "ClaudeBot"
];

function normalizeUrl(raw) {
  let u = (raw || "").trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) {
    u = "https://" + u;
  }
  try {
    const parsed = new URL(u);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ConversionClarityScanner/1.0)",
        ...(options.headers || {})
      }
    });
    return res;
  } finally {
    clearTimeout(id);
  }
}

function analyzeRobotsTxt(text) {
  if (!text) {
    return {
      found: false,
      blockedBots: [],
      allowedBots: AI_SEARCH_BOTS,
      points: 8,
      status: "warning",
      note: "No robots.txt found. Search bots can crawl by default, though explicit rules are cleaner."
    };
  }

  const lines = text.split(/\r?\n/).map(l => l.split("#")[0].trim()).filter(Boolean);
  let currentAgents = [];
  const rulesByAgent = {};

  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();

    if (key === "user-agent") {
      currentAgents.push(val.toLowerCase());
    } else if (key === "disallow" || key === "allow") {
      for (const agent of currentAgents) {
        if (!rulesByAgent[agent]) rulesByAgent[agent] = [];
        rulesByAgent[agent].push({ type: key, path: val });
      }
    }
    if (key !== "user-agent" && lines[lines.indexOf(line) + 1]?.toLowerCase().startsWith("user-agent")) {
      currentAgents = [];
    }
  }

  // Simpler block parser by User-agent sections
  const sections = [];
  let active = null;
  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!active || active.rules.length > 0) {
        active = { agents: [], rules: [] };
        sections.push(active);
      }
      active.agents.push(val.toLowerCase());
    } else if (active && (key === "disallow" || key === "allow")) {
      active.rules.push({ type: key, path: val });
    }
  }

  const blockedBots = [];
  for (const bot of AI_SEARCH_BOTS) {
    const bLower = bot.toLowerCase();
    const specific = sections.filter(s => s.agents.includes(bLower));
    const wildcard = sections.filter(s => s.agents.includes("*"));
    const applicable = specific.length > 0 ? specific : wildcard;

    let blockedRoot = false;
    for (const sec of applicable) {
      for (const r of sec.rules) {
        if (r.type === "disallow" && r.path === "/") blockedRoot = true;
        if (r.type === "allow" && r.path === "/") blockedRoot = false;
      }
    }
    if (blockedRoot) blockedBots.push(bot);
  }

  const allowedBots = AI_SEARCH_BOTS.filter(b => !blockedBots.includes(b));
  let points = 15;
  let status = "pass";
  let note = "Major AI search & assistant bots are allowed to read your pages.";

  if (blockedBots.length >= 4) {
    points = 0;
    status = "fail";
    note = `Blocked in robots.txt: ${blockedBots.join(", ")}. AI search tools cannot cite your site.`;
  } else if (blockedBots.length > 0) {
    points = 7;
    status = "warning";
    note = `Partially restricted: ${blockedBots.join(", ")} blocked in robots.txt.`;
  }

  return { found: true, blockedBots, allowedBots, points, status, note };
}

function analyzeHtml(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const metaDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const metaDescription = metaDescMatch ? metaDescMatch[1].trim() : "";

  const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)]
    .map(m => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const schemaMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const schemaTypes = [];
  for (const m of schemaMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : (parsed["@graph"] ? parsed["@graph"] : [parsed]);
      for (const item of items) {
        if (item && item["@type"]) {
          const t = Array.isArray(item["@type"]) ? item["@type"].join(", ") : item["@type"];
          schemaTypes.push(t);
        }
      }
    } catch {
      schemaTypes.push("Unparsed JSON-LD");
    }
  }

  const strippedText = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const wordCount = strippedText ? strippedText.split(" ").length : 0;

  const hasPriceSignal = /(\$\s?\d+|€\s?\d+|£\s?\d+|\bUSD\b|\bEUR\b|\bGBP\b|\bfree\b|\bpricing\b|\bguarantee\b|\brefund\b)/i.test(strippedText);
  const ctaMatches = [...html.matchAll(/<(a|button)[^>]*>([\s\S]*?)<\/(a|button)>/gi)]
    .map(m => m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(t => t.length >= 2 && t.length <= 45);

  // Scoring Block A Schema (up to 10 pts)
  let schemaPoints = 0;
  if (schemaTypes.length > 0) {
    const rich = schemaTypes.some(t => /Product|Offer|SoftwareApplication|FAQPage|Organization|WebSite|Service/i.test(t));
    schemaPoints = rich ? 10 : 6;
  }

  // Scoring Block B Clarity (up to 30 pts: 10 meta/h1 + 10 word depth + 10 offer/action signals)
  let metaPoints = 0;
  if (title.length >= 15 && title.length <= 75) metaPoints += 4;
  else if (title.length > 0) metaPoints += 2;

  if (metaDescription.length >= 50 && metaDescription.length <= 170) metaPoints += 3;
  else if (metaDescription.length > 0) metaPoints += 1;

  if (h1Matches.length === 1) metaPoints += 3;
  else if (h1Matches.length > 1) metaPoints += 1;

  let textPoints = 0;
  if (wordCount >= 220) textPoints = 10;
  else if (wordCount >= 90) textPoints = 6;
  else if (wordCount >= 25) textPoints = 3;

  let actionPoints = 0;
  if (ctaMatches.length >= 2) actionPoints += 5;
  else if (ctaMatches.length === 1) actionPoints += 3;
  if (hasPriceSignal) actionPoints += 5;

  return {
    title,
    metaDescription,
    h1Count: h1Matches.length,
    h1Sample: h1Matches[0] || "",
    wordCount,
    schemaCount: schemaTypes.length,
    schemaTypes: [...new Set(schemaTypes)].slice(0, 6),
    hasPriceSignal,
    ctaCount: ctaMatches.length,
    schemaPoints,
    metaPoints,
    textPoints,
    actionPoints
  };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();

  const rawUrl = req.method === "POST" ? req.body?.url : req.query?.url;
  const parsed = normalizeUrl(rawUrl);
  if (!parsed) {
    return res.status(400).json({ error: "Please enter a valid website URL (e.g., https://yourstore.com)." });
  }

  const origin = parsed.origin;
  const targetUrl = parsed.href;

  // 1. Fetch robots.txt
  let robotsText = null;
  try {
    const rRes = await fetchWithTimeout(`${origin}/robots.txt`, {}, 6000);
    if (rRes.ok) robotsText = await rRes.text();
  } catch {}
  const robotsAnalysis = analyzeRobotsTxt(robotsText);

  // 2. Fetch llms.txt
  let llmsFound = false;
  let llmsPoints = 0;
  try {
    const lRes = await fetchWithTimeout(`${origin}/llms.txt`, {}, 6000);
    const cType = (lRes.headers.get("content-type") || "").toLowerCase();
    if (lRes.ok && !cType.includes("text/html")) {
      const body = await lRes.text();
      if (body && body.trim().length > 30 && !/^\s*<!doctype html/i.test(body)) {
        llmsFound = true;
        llmsPoints = 5;
      }
    }
  } catch {}

  // 3. Fetch Page HTML
  let htmlAnalysis = {
    title: "",
    metaDescription: "",
    h1Count: 0,
    h1Sample: "",
    wordCount: 0,
    schemaCount: 0,
    schemaTypes: [],
    hasPriceSignal: false,
    ctaCount: 0,
    schemaPoints: 0,
    metaPoints: 0,
    textPoints: 0,
    actionPoints: 0
  };
  let htmlFetchOk = false;

  try {
    const pRes = await fetchWithTimeout(targetUrl, {}, 9000);
    if (pRes.ok) {
      const html = await pRes.text();
      htmlAnalysis = analyzeHtml(html);
      htmlFetchOk = true;
    }
  } catch {}

  // 4. Google PageSpeed Insights API (Mobile Performance + SEO)
  let psiPerformance = null;
  let psiSeo = null;
  let lcpSeconds = null;
  let speedPoints = 12;
  let seoPoints = 8;
  let psiAvailable = false;

  try {
    const apiKey = process.env.PAGESPEED_API_KEY ? `&key=${encodeURIComponent(process.env.PAGESPEED_API_KEY)}` : "";
    const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(targetUrl)}&strategy=mobile&category=performance&category=seo${apiKey}`;
    const psiRes = await fetchWithTimeout(psiUrl, {}, 18000);
    if (psiRes.ok) {
      const data = await psiRes.json();
      const cats = data?.lighthouseResult?.categories;
      const audits = data?.lighthouseResult?.audits;
      if (cats?.performance?.score != null) {
        psiPerformance = Math.round(cats.performance.score * 100);
        speedPoints = Math.round((psiPerformance / 100) * 25);
        psiAvailable = true;
      }
      if (cats?.seo?.score != null) {
        psiSeo = Math.round(cats.seo.score * 100);
        seoPoints = Math.round((psiSeo / 100) * 15);
      }
      const lcpMs = audits?.["largest-contentful-paint"]?.numericValue;
      if (typeof lcpMs === "number") {
        lcpSeconds = Number((lcpMs / 1000).toFixed(1));
      }
    }
  } catch {}

  const blockA = robotsAnalysis.points + llmsPoints + htmlAnalysis.schemaPoints; // /30
  const blockB = htmlAnalysis.metaPoints + htmlAnalysis.textPoints + htmlAnalysis.actionPoints; // /30
  const blockC = speedPoints + seoPoints; // /40
  const totalScore = Math.min(100, blockA + blockB + blockC);

  return res.status(200).json({
    scannedUrl: targetUrl,
    origin,
    totalScore,
    blocks: {
      aiAccess: { score: blockA, max: 30 },
      offerClarity: { score: blockB, max: 30 },
      mobileExperience: { score: blockC, max: 40 }
    },
    details: {
      robots: robotsAnalysis,
      llms: {
        found: llmsFound,
        points: llmsPoints,
        note: llmsFound
          ? "/llms.txt detected — AI assistants have a clean summary map."
          : "No /llms.txt file found at root. Adding one helps AI tools summarize your site accurately."
      },
      htmlFetchOk,
      html: htmlAnalysis,
      pagespeed: {
        available: psiAvailable,
        performance: psiPerformance,
        seo: psiSeo,
        lcpSeconds,
        speedPoints,
        seoPoints
      }
    }
  });
}
