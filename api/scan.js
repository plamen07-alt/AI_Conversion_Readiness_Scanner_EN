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
  let u = String(raw || "").trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) {
    u = "https://" + u;
  }
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed;
  } catch {
    return null;
  }
}

async function safeFetchText(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ConversionClarityScanner/2.0)"
      }
    });
    const contentType = String(res.headers.get("content-type") || "");
    const text = await res.text();
    return { ok: res.ok, status: res.status, contentType, text };
  } catch {
    return { ok: false, status: 0, contentType: "", text: "" };
  } finally {
    clearTimeout(timer);
  }
}

function analyzeRobots(text) {
  if (!text) {
    return {
      found: false,
      blockedBots: [],
      points: 8,
      note: "No robots.txt found. Search bots can crawl by default, though explicit rules are cleaner."
    };
  }

  const lines = text.split(/\r?\n/);
  let currentAgent = "";
  const blockedBots = [];
  const wildcardDisallowRoot = lines.some((line) => {
    const clean = line.split("#")[0].trim().toLowerCase();
    return clean === "disallow: /";
  });

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const lower = line.toLowerCase();
    if (lower.startsWith("user-agent:")) {
      currentAgent = line.slice("user-agent:".length).trim().toLowerCase();
    } else if (lower.startsWith("disallow:")) {
      const pathVal = line.slice("disallow:".length).trim();
      if (pathVal === "/") {
        for (const bot of AI_SEARCH_BOTS) {
          const bLower = bot.toLowerCase();
          if (currentAgent === bLower || (currentAgent === "*" && !blockedBots.includes(bot))) {
            if (!blockedBots.includes(bot)) blockedBots.push(bot);
          }
        }
      }
    }
  }

  if (wildcardDisallowRoot && blockedBots.length === 0) {
    for (const bot of AI_SEARCH_BOTS) blockedBots.push(bot);
  }

  let points = 15;
  let note = "Major AI search & assistant bots are not root-blocked in robots.txt.";
  if (blockedBots.length >= 4) {
    points = 0;
    note = `Blocked at root in robots.txt: ${blockedBots.join(", ")}. AI tools may fail to index or cite your site.`;
  } else if (blockedBots.length > 0) {
    points = 7;
    note = `Some AI bots restricted in robots.txt: ${blockedBots.join(", ")}.`;
  }

  return { found: true, blockedBots, points, note };
}

function extractBetween(html, startTag, endTag) {
  const sIdx = html.toLowerCase().indexOf(startTag.toLowerCase());
  if (sIdx === -1) return "";
  const afterStart = sIdx + startTag.length;
  const eIdx = html.toLowerCase().indexOf(endTag.toLowerCase(), afterStart);
  if (eIdx === -1) return "";
  return html.slice(afterStart, eIdx).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function analyzeHtml(html) {
  const lower = html.toLowerCase();
  const title = extractBetween(html, "<title>", "</title>");

  let metaDescription = "";
  const descIdx = lower.indexOf('name="description"');
  if (descIdx !== -1) {
    const tagStart = html.lastIndexOf("<", descIdx);
    const tagEnd = html.indexOf(">", descIdx);
    if (tagStart !== -1 && tagEnd !== -1) {
      const tag = html.slice(tagStart, tagEnd + 1);
      const cIdx = tag.toLowerCase().indexOf('content="');
      if (cIdx !== -1) {
        const cStart = cIdx + 9;
        const cEnd = tag.indexOf('"', cStart);
        if (cEnd !== -1) metaDescription = tag.slice(cStart, cEnd).trim();
      }
    }
  }

  const h1Sample = extractBetween(html, "<h1", "</h1>").replace(/^[^>]*>/, "").trim();
  const h1Count = (lower.match(/<h1[\s>]/g) || []).length;

  const plainText = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const words = plainText ? plainText.split(" ").filter(Boolean) : [];
  const wordCount = words.length;

  const hasSchema = lower.includes("application/ld+json");
  const hasPriceSignal = /(\$\s?\d+|€\s?\d+|£\s?\d+|\busd\b|\beur\b|\bgbp\b|\bfree\b|\bpricing\b|\bguarantee\b|\brefund\b)/i.test(plainText);

  let schemaPoints = hasSchema ? 10 : 0;
  let metaPoints = 0;
  if (title.length >= 10) metaPoints += 4;
  if (metaDescription.length >= 40) metaPoints += 3;
  if (h1Count === 1) metaPoints += 3;
  else if (h1Count > 1) metaPoints += 1;

  let textPoints = 0;
  if (wordCount >= 200) textPoints = 10;
  else if (wordCount >= 80) textPoints = 6;
  else if (wordCount >= 20) textPoints = 3;

  let actionPoints = 0;
  if (lower.includes("<button") || lower.includes("<a ")) actionPoints += 5;
  if (hasPriceSignal) actionPoints += 5;

  return {
    title,
    metaDescription,
    h1Count,
    h1Sample,
    wordCount,
    schemaCount: hasSchema ? 1 : 0,
    schemaTypes: hasSchema ? ["JSON-LD Detected"] : [],
    hasPriceSignal,
    schemaPoints,
    metaPoints,
    textPoints,
    actionPoints
  };
}

export default async function handler(req, res) {
  try {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      return res.status(200).json({ ok: true });
    }

    let rawUrl = "";
    if (req.method === "POST") {
      if (typeof req.body === "string") {
        try {
          rawUrl = JSON.parse(req.body).url || "";
        } catch {
          rawUrl = "";
        }
      } else if (req.body && typeof req.body === "object") {
        rawUrl = req.body.url || "";
      }
    } else if (req.query && req.query.url) {
      rawUrl = String(req.query.url);
    }

    const parsed = normalizeUrl(rawUrl);
    if (!parsed) {
      return res.status(400).json({ error: "Please enter a valid website URL (e.g., https://yourstore.com)." });
    }

    const origin = parsed.origin;
    const targetUrl = parsed.href;
    const isSubpath = parsed.pathname && parsed.pathname !== "/" && parsed.pathname.length > 1;

    const robotsRes = await safeFetchText(`${origin}/robots.txt`, 5000);
    const robotsAnalysis = analyzeRobots(robotsRes.ok ? robotsRes.text : "");

    const llmsRes = await safeFetchText(`${origin}/llms.txt`, 5000);
    const llmsFound =
      llmsRes.ok &&
      !llmsRes.contentType.toLowerCase().includes("text/html") &&
      llmsRes.text.trim().length > 25 &&
      !llmsRes.text.trim().toLowerCase().startsWith("<!doctype html");
    const llmsPoints = llmsFound ? 5 : 0;

    const pageRes = await safeFetchText(targetUrl, 7000);
    const htmlAnalysis = pageRes.ok
      ? analyzeHtml(pageRes.text)
      : {
          title: "",
          metaDescription: "",
          h1Count: 0,
          h1Sample: "",
          wordCount: 0,
          schemaCount: 0,
          schemaTypes: [],
          hasPriceSignal: false,
          schemaPoints: 0,
          metaPoints: 0,
          textPoints: 0,
          actionPoints: 0
        };

    let psiPerformance = null;
    let psiSeo = null;
    let lcpSeconds = null;
    let speedPoints = 12;
    let seoPoints = 8;
    let psiAvailable = false;

    const apiKey = process.env.PAGESPEED_API_KEY
      ? `&key=${encodeURIComponent(process.env.PAGESPEED_API_KEY)}`
      : "";
    const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(targetUrl)}&strategy=mobile&category=performance&category=seo${apiKey}`;
    const psiRes = await safeFetchText(psiUrl, 16000);

    if (psiRes.ok && psiRes.text) {
      try {
        const data = JSON.parse(psiRes.text);
        const perfScore = data?.lighthouseResult?.categories?.performance?.score;
        const seoScore = data?.lighthouseResult?.categories?.seo?.score;
        const lcpMs = data?.lighthouseResult?.audits?.["largest-contentful-paint"]?.numericValue;

        if (typeof perfScore === "number") {
          psiPerformance = Math.round(perfScore * 100);
          speedPoints = Math.round((psiPerformance / 100) * 25);
          psiAvailable = true;
        }
        if (typeof seoScore === "number") {
          psiSeo = Math.round(seoScore * 100);
          seoPoints = Math.round((psiSeo / 100) * 15);
        }
        if (typeof lcpMs === "number") {
          lcpSeconds = Number((lcpMs / 1000).toFixed(1));
        }
      } catch {}
    }

    const blockA = robotsAnalysis.points + llmsPoints + htmlAnalysis.schemaPoints;
    const blockB = htmlAnalysis.metaPoints + htmlAnalysis.textPoints + htmlAnalysis.actionPoints;
    const blockC = speedPoints + seoPoints;
    const totalScore = Math.min(100, blockA + blockB + blockC);

    return res.status(200).json({
      scannedUrl: targetUrl,
      origin,
      isSubpath,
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
            ? "/llms.txt detected at root — AI assistants have a clean summary map."
            : "No /llms.txt file found at root. Adding one helps AI tools summarize your site accurately."
        },
        htmlFetchOk: pageRes.ok,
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
  } catch (err) {
    return res.status(500).json({
      error: err && err.message ? err.message : "Scan failed on server."
    });
  }
}
