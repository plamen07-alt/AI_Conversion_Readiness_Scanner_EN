// Serverless Function: /api/scan.js (Node.js 18+ on Vercel — $0 cost)
// Checks robots.txt, llms.txt, sitemap.xml, page HTML (Schema, Forms, Technical SEO, AI/SPA CSR shell), and Google PageSpeed Insights Mobile API.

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
        "User-Agent": "Mozilla/5.0 (compatible; ConversionClarityScanner/1.1)",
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
      hasSitemapDirective: false,
      blockedBots: [],
      allowedBots: AI_SEARCH_BOTS,
      points: 6,
      status: "warning",
      note: "No robots.txt found. Search bots can crawl by default, though explicit AI & Sitemap rules are cleaner."
    };
  }

  const rawLines = text.split(/\r?\n/).map(l => l.split("#")[0].trim()).filter(Boolean);
  const hasSitemapDirective = rawLines.some(l => /^sitemap:\s*https?:\/\//i.test(l));

  const sections = [];
  let active = null;
  for (const line of rawLines) {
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
  let points = 12;
  let status = "pass";
  let note = "Major AI search & assistant bots are allowed to read your pages.";

  if (blockedBots.length >= 4) {
    points = 0;
    status = "fail";
    note = `Blocked in robots.txt: ${blockedBots.join(", ")}. AI search tools cannot cite your site.`;
  } else if (blockedBots.length > 0) {
    points = 6;
    status = "warning";
    note = `Partially restricted: ${blockedBots.join(", ")} blocked in robots.txt.`;
  }

  return { found: true, hasSitemapDirective, blockedBots, allowedBots, points, status, note };
}

function analyzeForms(html) {
  const formMatches = [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];
  const formCount = formMatches.length;
  let deadFormCount = 0;
  let workingFormCount = 0;
  let hasEmailInput = false;

  for (const m of formMatches) {
    const attrs = m[1] || "";
    const inner = m[2] || "";
    const hasEmail = /type=["']?email["']?/i.test(inner) || /name=["']?email["']?/i.test(inner);
    if (hasEmail) hasEmailInput = true;

    const actionMatch = attrs.match(/\baction\s*=\s*["']([^"']*)["']/i);
    const actionVal = actionMatch ? actionMatch[1].trim() : "";
    const hasRealAction = Boolean(
      actionVal &&
      actionVal !== "#" &&
      !/^javascript:/i.test(actionVal)
    );
    const hasHandlerAttr = /\bonSubmit\s*=/i.test(attrs);
    const hasMethodPost = /\bmethod\s*=\s*["']?post["']?/i.test(attrs);

    // Search/filter/calculator forms without contact/lead fields are not dead lead forms
    const isSearchForm = /\brole\s*=\s*["']?search["']?/i.test(attrs) || /type=["']?search["']?/i.test(inner);
    const isLeadForm = hasEmail || /<textarea\b/i.test(inner) || /type=["']?tel["']?/i.test(inner) || /\b(contact|subscribe|newsletter|signup|sign-up|quote|message)\b/i.test(attrs + " " + inner);
    if (isSearchForm || !isLeadForm) {
      workingFormCount++;
      continue;
    }

    if (hasRealAction || hasHandlerAttr || (hasMethodPost && actionVal)) {
      workingFormCount++;
    } else {
      deadFormCount++;
    }
  }

  return {
    formCount,
    workingFormCount,
    deadFormCount,
    hasEmailInput
  };
}

function analyzeHtml(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const metaDescMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const metaDescription = metaDescMatch ? metaDescMatch[1].trim() : "";

  const canonicalMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']*)["'][^>]+rel=["']canonical["']/i);
  const canonicalUrl = canonicalMatch ? canonicalMatch[1].trim() : "";

  const robotsMetaMatch =
    html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']robots["']/i);
  const robotsMeta = robotsMetaMatch ? robotsMetaMatch[1].toLowerCase() : "";
  const hasNoindex = /\bnoindex\b/i.test(robotsMeta);

  const hasOgTitle = /<meta[^>]+property=["']og:title["']/i.test(html);
  const hasOgDesc = /<meta[^>]+property=["']og:description["']/i.test(html);
  const hasOgImage = /<meta[^>]+property=["']og:image["']/i.test(html);
  const ogCount = [hasOgTitle, hasOgDesc, hasOgImage].filter(Boolean).length;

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

  const hasEmptySpaMount = /<div\b[^>]*\bid=["'](?:root|app|__next)["'][^>]*>\s*<\/div>/i.test(html);
  const spaWarning = hasEmptySpaMount && wordCount < 50;

  const hasPriceSignal = /(\$\s?\d+|€\s?\d+|£\s?\d+|\bUSD\b|\bEUR\b|\bGBP\b|\bfree\b|\bpricing\b|\bguarantee\b|\brefund\b)/i.test(strippedText);
  const ctaMatches = [...html.matchAll(/<(a|button)[^>]*>([\s\S]*?)<\/(a|button)>/gi)]
    .map(m => m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(t => t.length >= 2 && t.length <= 45);

  const forms = analyzeForms(html);
  const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const imgMatches = [...html.matchAll(/<img\b[^>]*>/gi)];
  const totalImages = imgMatches.length;
  const imagesWithoutAlt = imgMatches.filter(m => !/\balt\s*=\s*["'][^"']+["']/i.test(m[0])).length;
  const htmlKb = Number((Buffer.byteLength(html, "utf8") / 1024).toFixed(1));

  // Scoring Block A Schema (up to 8 pts)
  let schemaPoints = 0;
  if (schemaTypes.length > 0) {
    const rich = schemaTypes.some(t => /Product|Offer|SoftwareApplication|FAQPage|Organization|WebSite|Service|MedicalWebPage/i.test(t));
    schemaPoints = rich ? 8 : 5;
  }

  // Scoring Block B Clarity (up to 30 pts: 10 meta/canonical + 10 word depth + 10 offer/CTA/form health)
  let metaPoints = 0;
  if (title.length >= 15 && title.length <= 75) metaPoints += 4;
  else if (title.length > 0) metaPoints += 2;

  if (metaDescription.length >= 50 && metaDescription.length <= 170) metaPoints += 3;
  else if (metaDescription.length > 0) metaPoints += 1;

  if (h1Matches.length === 1) metaPoints += 2;
  else if (h1Matches.length > 1) metaPoints += 1;

  if (canonicalUrl) metaPoints += 1;

  let textPoints = 0;
  if (wordCount >= 220) textPoints = 10;
  else if (wordCount >= 90) textPoints = 6;
  else if (wordCount >= 25) textPoints = 3;

  let actionPoints = 0;
  if (ctaMatches.length >= 2) actionPoints += 4;
  else if (ctaMatches.length === 1) actionPoints += 2;
  if (hasPriceSignal) actionPoints += 4;
  if (forms.deadFormCount === 0) actionPoints += 2;

  return {
    title,
    metaDescription,
    canonicalUrl,
    hasNoindex,
    hasViewport,
    totalImages,
    imagesWithoutAlt,
    htmlKb,
    ogCount,
    hasOgImage,
    h1Count: h1Matches.length,
    h1Sample: h1Matches[0] || "",
    wordCount,
    spaWarning,
    schemaCount: schemaTypes.length,
    schemaTypes: [...new Set(schemaTypes)].slice(0, 6),
    hasPriceSignal,
    ctaCount: ctaMatches.length,
    forms,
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
  const isHttps = parsed.protocol === "https:";
  const apiKey = process.env.PAGESPEED_API_KEY ? `&key=${encodeURIComponent(process.env.PAGESPEED_API_KEY)}` : "";
  const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(targetUrl)}&strategy=mobile&category=performance&category=seo${apiKey}`;

  const pageStartMs = Date.now();
  let responseTimeMs = null;

  // Run robots.txt, llms.txt, sitemap.xml, target HTML, and Google PageSpeed Insights in parallel
  const [robotsRes, llmsRes, sitemapRes, pageRes, psiSettled] = await Promise.allSettled([
    fetchWithTimeout(`${origin}/robots.txt`, {}, 6000),
    fetchWithTimeout(`${origin}/llms.txt`, {}, 6000),
    fetchWithTimeout(`${origin}/sitemap.xml`, {}, 6000),
    fetchWithTimeout(targetUrl, {}, 9000).then(r => {
      responseTimeMs = Date.now() - pageStartMs;
      return r;
    }),
    fetchWithTimeout(psiUrl, {}, 24000)
  ]);

  // 1. Analyze robots.txt
  let robotsText = null;
  if (robotsRes.status === "fulfilled" && robotsRes.value.ok) {
    try {
      const cType = (robotsRes.value.headers.get("content-type") || "").toLowerCase();
      if (!cType.includes("text/html")) {
        robotsText = await robotsRes.value.text();
      }
    } catch {}
  }
  const robotsAnalysis = analyzeRobotsTxt(robotsText);

  // 2. Analyze llms.txt
  let llmsFound = false;
  let llmsPoints = 0;
  if (llmsRes.status === "fulfilled" && llmsRes.value.ok) {
    try {
      const cType = (llmsRes.value.headers.get("content-type") || "").toLowerCase();
      if (!cType.includes("text/html")) {
        const body = await llmsRes.value.text();
        if (body && body.trim().length > 30 && !/^\s*<!doctype html/i.test(body)) {
          llmsFound = true;
          llmsPoints = 5;
        }
      }
    } catch {}
  }

  // 3. Analyze sitemap.xml
  let sitemapFound = false;
  let sitemapUrlCount = 0;
  let sitemapPoints = 0;
  if (sitemapRes.status === "fulfilled" && sitemapRes.value.ok) {
    try {
      const body = await sitemapRes.value.text();
      if (/<(urlset|sitemapindex)\b/i.test(body)) {
        sitemapFound = true;
        sitemapPoints = 5;
        sitemapUrlCount = (body.match(/<loc>/gi) || []).length;
      }
    } catch {}
  }

  // 4. Analyze Page HTML
  let htmlAnalysis = {
    title: "",
    metaDescription: "",
    canonicalUrl: "",
    hasNoindex: false,
    ogCount: 0,
    hasOgImage: false,
    h1Count: 0,
    h1Sample: "",
    wordCount: 0,
    spaWarning: false,
    schemaCount: 0,
    schemaTypes: [],
    hasPriceSignal: false,
    ctaCount: 0,
    forms: { formCount: 0, workingFormCount: 0, deadFormCount: 0, hasEmailInput: false },
    schemaPoints: 0,
    metaPoints: 0,
    textPoints: 0,
    actionPoints: 0
  };
  let htmlFetchOk = false;

  if (pageRes.status === "fulfilled" && pageRes.value.ok) {
    try {
      const html = await pageRes.value.text();
      htmlAnalysis = analyzeHtml(html);
      htmlFetchOk = true;
    } catch {}
  }

  // 5. Google PageSpeed Insights API (Mobile Performance + SEO) with real heuristic fallback
  let psiPerformance = null;
  let psiSeo = null;
  let lcpSeconds = null;
  let speedPoints = 12;
  let seoPoints = 8;
  let psiAvailable = false;
  let psiReason = "";

  if (psiSettled.status === "fulfilled") {
    const psiRes = psiSettled.value;
    if (psiRes.ok) {
      try {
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
      } catch {
        psiReason = "Invalid PageSpeed JSON response.";
      }
    } else {
      psiReason = psiRes.status === 429
        ? "PageSpeed API quota exceeded (add PAGESPEED_API_KEY in Vercel)."
        : `PageSpeed API returned HTTP ${psiRes.status}.`;
    }
  } else {
    psiReason = "PageSpeed API timed out (>24s).";
  }

  // Real heuristic fallback if PageSpeed is unavailable so score reflects actual mobile & SEO signals
  if (!psiAvailable) {
    let fallbackSpeed = 6;
    if (isHttps) fallbackSpeed += 4;
    if (htmlAnalysis.hasViewport) fallbackSpeed += 5;
    if (responseTimeMs !== null) {
      if (responseTimeMs <= 500) fallbackSpeed += 6;
      else if (responseTimeMs <= 1200) fallbackSpeed += 4;
      else if (responseTimeMs <= 2500) fallbackSpeed += 2;
    }
    if (htmlAnalysis.htmlKb > 0 && htmlAnalysis.htmlKb <= 250) fallbackSpeed += 4;
    else if (htmlAnalysis.htmlKb > 250 && htmlAnalysis.htmlKb <= 500) fallbackSpeed += 2;
    speedPoints = Math.min(25, fallbackSpeed);

    let fallbackSeo = 0;
    if (!htmlAnalysis.hasNoindex && htmlFetchOk) fallbackSeo += 4;
    if (htmlAnalysis.title) fallbackSeo += 3;
    if (htmlAnalysis.metaDescription) fallbackSeo += 3;
    if (htmlAnalysis.canonicalUrl) fallbackSeo += 2;
    if (htmlAnalysis.hasViewport) fallbackSeo += 2;
    if (htmlAnalysis.totalImages === 0 || htmlAnalysis.imagesWithoutAlt === 0) fallbackSeo += 1;
    seoPoints = Math.min(15, fallbackSeo);
  }

  const blockA = robotsAnalysis.points + llmsPoints + sitemapPoints + htmlAnalysis.schemaPoints; // /30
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
      sitemap: {
        found: sitemapFound,
        urlCount: sitemapUrlCount,
        points: sitemapPoints,
        note: sitemapFound
          ? `/sitemap.xml detected (${sitemapUrlCount} URLs listed).`
          : "No /sitemap.xml found at root — Google Search Console & AI crawlers may miss deep pages."
      },
      htmlFetchOk,
      html: htmlAnalysis,
      pagespeed: {
        available: psiAvailable,
        reason: psiReason,
        responseTimeMs,
        performance: psiPerformance,
        seo: psiSeo,
        lcpSeconds,
        speedPoints,
        seoPoints
      }
    }
  });
}
