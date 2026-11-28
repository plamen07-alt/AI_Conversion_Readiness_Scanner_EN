(function () {
  var PRODUCT_LINKS = {
    geoAndStage1: "https://payhip.com/b/bEDqM",
    pageArchitecture: "https://payhip.com/b/r8ILJ",
    hesitationDecoder: "https://payhip.com/b/p5324",
    checkoutDecoder: "https://payhip.com/b/K6oUb"
  };

  var form = document.getElementById("scanForm");
  var urlInput = document.getElementById("urlInput");
  var scanBtn = document.getElementById("scanBtn");
  var errorBox = document.getElementById("errorBox");
  var resultsArea = document.getElementById("resultsArea");

  if (!form || !urlInput || !scanBtn) return;

  var pillarChartInstance = null;
  var revenueChartInstance = null;
  var lastScanData = null;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateChartsAndCalculator() {
    var sessionsEl = document.getElementById("sessionsInput");
    var cvrEl = document.getElementById("cvrInput");
    var aovEl = document.getElementById("aovInput");
    var sessions = sessionsEl ? parseFloat(sessionsEl.value) : NaN;
    var cvr = cvrEl ? parseFloat(cvrEl.value) : NaN;
    var aov = aovEl ? parseFloat(aovEl.value) : NaN;

    var box = document.getElementById("calcResultBox");
    var placeholder = document.getElementById("revenuePlaceholder");
    var chartWrap = document.getElementById("revenueChartWrap");

    var hasInputs = sessions > 0 && cvr > 0 && aov > 0;

    if (!hasInputs) {
      if (box) box.classList.add("hidden");
      if (placeholder) placeholder.classList.remove("hidden");
      if (chartWrap) chartWrap.classList.add("hidden");
      if (revenueChartInstance) {
        revenueChartInstance.destroy();
        revenueChartInstance = null;
      }
    } else {
      var currentRev = sessions * (cvr / 100) * aov;
      var conservativeRev = sessions * ((cvr + 0.3) / 100) * aov;
      var realisticRev = sessions * ((cvr + 0.7) / 100) * aov;
      var strongRev = sessions * ((cvr + 1.2) / 100) * aov;
      var extraRealistic = realisticRev - currentRev;

      if (placeholder) placeholder.classList.add("hidden");
      if (chartWrap) chartWrap.classList.remove("hidden");
      if (box) {
        box.classList.remove("hidden");
        box.innerHTML =
          "<strong>Rough Estimate ($0 Extra Traffic):</strong> At <strong>" +
          sessions.toLocaleString() +
          "</strong> monthly visitors, <strong>" +
          cvr.toFixed(1) +
          "%</strong> conversion, and <strong>$" +
          aov +
          "</strong> average value, current estimated revenue is <strong>$" +
          Math.round(currentRev).toLocaleString() +
          "/mo</strong>. A practical <strong>+0.7%</strong> conversion gain (" +
          (cvr + 0.7).toFixed(1) +
          "%) from removing hesitation and checkout friction equals roughly <strong>+$" +
          Math.round(extraRealistic).toLocaleString() +
          "/mo</strong> (<strong>+$" +
          Math.round(extraRealistic * 12).toLocaleString() +
          "/yr</strong>).";
      }

      var revCanvas = document.getElementById("revenueChart");
      if (revCanvas && typeof Chart !== "undefined") {
        if (revenueChartInstance) revenueChartInstance.destroy();
        revenueChartInstance = new Chart(revCanvas.getContext("2d"), {
          type: "bar",
          data: {
            labels: ["Current", "+0.3% CVR", "+0.7% CVR", "+1.2% CVR"],
            datasets: [{
              label: "Est. Monthly Revenue ($)",
              data: [
                Math.round(currentRev),
                Math.round(conservativeRev),
                Math.round(realisticRev),
                Math.round(strongRev)
              ],
              backgroundColor: ["#94a3b8", "#60a5fa", "#1e3a8a", "#0f766e"],
              borderRadius: 6
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              y: {
                beginAtZero: true,
                ticks: { callback: function (v) { return "$" + Number(v).toLocaleString(); } }
              }
            }
          }
        });
      }
    }

    var pCanvas = document.getElementById("pillarChart");
    if (lastScanData && pCanvas && typeof Chart !== "undefined") {
      var bA = lastScanData.blocks.aiAccess;
      var bB = lastScanData.blocks.offerClarity;
      var bC = lastScanData.blocks.mobileExperience;

      var pctA = Math.round((bA.score / bA.max) * 100);
      var pctB = Math.round((bB.score / bB.max) * 100);
      var pctC = Math.round((bC.score / bC.max) * 100);

      if (pillarChartInstance) pillarChartInstance.destroy();
      pillarChartInstance = new Chart(pCanvas.getContext("2d"), {
        type: "bar",
        data: {
          labels: ["AI Access & Schema", "Page & Offer Clarity", "Mobile Speed & SEO"],
          datasets: [
            {
              label: "Your Score (%)",
              data: [pctA, pctB, pctC],
              backgroundColor: "#1e3a8a",
              borderRadius: 6
            },
            {
              label: "Target Benchmark (80%)",
              data: [80, 80, 80],
              backgroundColor: "#cbd5e1",
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              max: 100,
              ticks: { callback: function (v) { return v + "%"; } }
            }
          }
        }
      });
    }
  }

  ["sessionsInput", "cvrInput", "aovInput"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener("input", updateChartsAndCalculator);
  });

  function buildFindings(data) {
    var robots = data.details.robots;
    var llms = data.details.llms;
    var html = data.details.html;
    var pagespeed = data.details.pagespeed;
    var findings = [];

    var aiIssues = robots.blockedBots.length > 0 || !llms.found || html.schemaCount === 0;
    findings.push({
      title: "AI Search Bot Access, llms.txt & Structured Schema",
      badgeText: aiIssues ? "Needs Attention" : "Strong",
      badgeClass: aiIssues ? "band-warn" : "band-good",
      summary: robots.note + " " + llms.note + " " + (html.schemaCount > 0 ? "Detected JSON-LD schema: " + html.schemaTypes.join(", ") + "." : "No JSON-LD structured data detected on this page."),
      diyStep: "Check " + data.origin + "/robots.txt for OAI-SearchBot, Claude-SearchBot, and PerplexityBot rules, and add a plain-text /llms.txt summary file at your root domain.",
      toolText: "For a structured 50-point website & GEO audit matrix and entity clarity checks, review the ",
      toolName: "Website & GEO Audit Playbook + 50-Point Matrix",
      toolUrl: PRODUCT_LINKS.geoAndStage1
    });

    var clarityIssues = html.wordCount < 200 || !html.hasPriceSignal || html.h1Count !== 1;
    findings.push({
      title: "Above-the-Fold & Offer Clarity (Human + AI Readability)",
      badgeText: clarityIssues ? "Clarity Gap Found" : "Clear Structure",
      badgeClass: clarityIssues ? "band-warn" : "band-good",
      summary: "Title: " + (html.title ? '"' + html.title + '"' : "Missing / JS-rendered") + " • H1 count: " + html.h1Count + " • Static HTML words: " + html.wordCount + " • Price/guarantee terms in static HTML: " + (html.hasPriceSignal ? "Yes" : "Not detected") + ".",
      diyStep: "Run your page copy through Hemingway Editor (target Grade 6-8) and verify that within 5 seconds a first-time visitor sees what it is, exact file/offer format, total price, and refund rule.",
      toolText: "To score 6 hesitation brakes, map silent doubts, and write calm rewrites, use the ",
      toolName: "Silent Drop-Off & Hesitation Decoder",
      toolUrl: PRODUCT_LINKS.hesitationDecoder
    });

    findings.push({
      title: "Pre-Checkout & Payment Step Friction",
      badgeText: "Manual Check Recommended",
      badgeClass: "band-warn",
      summary: "Most stores lose roughly 65-75% of checkout starts due to surprise VAT/shipping, forced accounts, coupon-box distractions, or missing reassurance right under the Buy button.",
      diyStep: "Test your checkout in a mobile incognito browser on cellular data while logged out of saved wallets/accounts, and count every field and total-price surprise.",
      toolText: "To inspect 36 checkout checkpoints, cut extra fields, and add calm pre-checkout bridge copy, explore the ",
      toolName: "Checkout Leak & Abandonment Decoder",
      toolUrl: PRODUCT_LINKS.checkoutDecoder
    });

    var perf = pagespeed.performance;
    var slowMobile = perf !== null && perf < 75;
    findings.push({
      title: "Mobile Load Speed & Thumb Experience",
      badgeText: perf === null ? "Run Manual Check" : "Mobile Score: " + perf + "/100",
      badgeClass: perf === null ? "band-warn" : (slowMobile ? "band-bad" : "band-good"),
      summary: perf !== null
        ? "Mobile Performance: " + perf + "/100 • Mobile SEO: " + pagespeed.seo + "/100" + (pagespeed.lcpSeconds ? " • LCP: " + pagespeed.lcpSeconds + "s" : "") + ". Slow mobile rendering increases bounce before visitors read your headline."
        : "PageSpeed API did not return a live score in time for this URL. Open Google PageSpeed Insights directly to check mobile load speed and Core Web Vitals.",
      diyStep: "Open Google PageSpeed Insights for your URL, compress oversized images, and avoid early popups that cover your primary button on mobile.",
      toolText: "For clean mobile-first page blueprints and conversion structure, check the ",
      toolName: "High-Converting Page Architecture Kit",
      toolUrl: PRODUCT_LINKS.pageArchitecture
    });

    return findings;
  }

  function buildPrompts(scannedUrl) {
    return [
      {
        title: "Prompt 1 — Live AI Visibility & Competitor Check",
        text: "Check what you currently know about the website " + scannedUrl + " and the brand behind it. Summarize in 4 short bullets: (1) what the site offers, (2) who it is best for, (3) exact pricing, formats, or terms you can verify, and (4) 2-3 competitors you would recommend instead. If any detail is unclear or missing from reliable sources, state that directly instead of guessing."
      },
      {
        title: "Prompt 2 — Dual-Audience Fact & Ambiguity Audit",
        text: "Act as both a cautious first-time buyer on a phone and an AI search assistant summarizing an offer. Read my page copy below and list: (1) what is delivered and in what exact format/timeline, (2) the top 3 unanswered questions that create hesitation before clicking Buy, and (3) a calm, zero-hype 4-line summary block I can place right above my primary button.\n\nPage Copy: [PASTE YOUR LANDING PAGE COPY HERE]"
      },
      {
        title: "Prompt 3 — Mobile Checkout & Silent Drop-Off Check",
        text: "Review my offer and checkout steps below from the perspective of a skeptical mobile visitor. Identify the top 4 moments where someone might quietly abandon due to surprise fees/VAT, extra form fields, unclear delivery, or risk doubt-and give one concrete, calm fix for each.\n\nOffer & Checkout Steps: [PASTE YOUR BUY BOX & CHECKOUT DETAILS HERE]"
      }
    ];
  }

  var copySummaryBtn = document.getElementById("copySummaryBtn");
  if (copySummaryBtn) {
    copySummaryBtn.addEventListener("click", function () {
      if (!lastScanData) return;
      var d = lastScanData;
      var summary = [
        "URL: " + d.scannedUrl,
        "Total Readiness Score: " + d.totalScore + "/100",
        "AI Access & Schema: " + d.blocks.aiAccess.score + "/" + d.blocks.aiAccess.max,
        "Page & Offer Clarity: " + d.blocks.offerClarity.score + "/" + d.blocks.offerClarity.max,
        "Mobile Speed & SEO: " + d.blocks.mobileExperience.score + "/" + d.blocks.mobileExperience.max,
        "Blocked AI Bots: " + (d.details.robots.blockedBots.length ? d.details.robots.blockedBots.join(", ") : "None"),
        "llms.txt Found: " + (d.details.llms.found ? "Yes" : "No")
      ].join("\n");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(summary);
      }
      copySummaryBtn.textContent = "Summary Copied!";
      setTimeout(function () { copySummaryBtn.textContent = "Copy Audit Summary for Workbook"; }, 1800);
    });
  }

  function startScan(e) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (errorBox) errorBox.classList.add("hidden");
    if (resultsArea) resultsArea.classList.add("hidden");
    scanBtn.disabled = true;
    scanBtn.textContent = "Scanning...";

    var target = encodeURIComponent(urlInput.value.trim());
    fetch("/api/scan?url=" + target, { method: "GET" })
      .then(function (res) {
        return res.text().then(function (txt) {
          var parsed = null;
          try { parsed = JSON.parse(txt); } catch (parseErr) {}
          if (!res.ok) {
            throw new Error((parsed && parsed.error) || "Scan failed (HTTP " + res.status + ").");
          }
          if (!parsed) {
            throw new Error("Invalid response from server.");
          }
          return parsed;
        });
      })
      .then(function (data) {
        lastScanData = data;
        document.getElementById("scannedUrlLabel").textContent = data.scannedUrl;
        document.getElementById("totalScoreNum").textContent = data.totalScore;

        var subNote = document.getElementById("subpathNote");
        if (subNote) {
          if (data.isSubpath) {
            subNote.classList.remove("hidden");
            subNote.innerHTML = "<strong>Note on Sub-URLs:</strong> <code>robots.txt</code> and <code>/llms.txt</code> are checked at the root domain (<code>" + escapeHtml(data.origin) + "</code>), while HTML and PageSpeed are checked on the specific URL entered. If a page renders mostly via client-side JavaScript or sits behind a platform wrapper, static HTML word count may look lower than what users see in a browser.";
          } else {
            subNote.classList.add("hidden");
          }
        }

        var badge = document.getElementById("scoreBadge");
        if (badge) {
          badge.className = "score-badge " + (data.totalScore >= 80 ? "band-good" : data.totalScore >= 55 ? "band-warn" : "band-bad");
        }

        document.getElementById("scoreHeadline").textContent =
          data.totalScore >= 80 ? "Strong Technical & Clarity Foundation" :
          data.totalScore >= 55 ? "Solid Base — Noticeable AI & Conversion Leaks Found" :
          "High Silent Drop-Off & AI Visibility Risk";

        document.getElementById("scoreSummary").textContent =
          "Compare your pillar scores against the 80% benchmark, test live AI answers, and review practical fix options.";

        var bA = data.blocks.aiAccess;
        var bB = data.blocks.offerClarity;
        var bC = data.blocks.mobileExperience;

        document.getElementById("pillarAScore").textContent = bA.score + "/" + bA.max;
        document.getElementById("pillarABar").style.width = Math.round((bA.score / bA.max) * 100) + "%";
        document.getElementById("pillarANote").textContent = data.details.robots.blockedBots.length + " blocked AI bots • llms.txt: " + (data.details.llms.found ? "Yes" : "No") + " • Schema: " + (data.details.html.schemaCount ? "Yes" : "No");

        document.getElementById("pillarBScore").textContent = bB.score + "/" + bB.max;
        document.getElementById("pillarBBar").style.width = Math.round((bB.score / bB.max) * 100) + "%";
        document.getElementById("pillarBNote").textContent = data.details.html.wordCount + " HTML words • H1 tags: " + data.details.html.h1Count + " • Offer/price cues: " + (data.details.html.hasPriceSignal ? "Yes" : "Weak");

        document.getElementById("pillarCScore").textContent = bC.score + "/" + bC.max;
        document.getElementById("pillarCBar").style.width = Math.round((bC.score / bC.max) * 100) + "%";
        document.getElementById("pillarCNote").textContent = data.details.pagespeed.available
          ? "Mobile Perf: " + data.details.pagespeed.performance + "/100 • SEO: " + data.details.pagespeed.seo + "/100"
          : "PageSpeed data unavailable — use free link below";

        updateChartsAndCalculator();

        var findings = buildFindings(data);
        document.getElementById("findingsList").innerHTML = findings.map(function (f) {
          return (
            '<div class="finding">' +
              '<div class="finding-header">' +
                '<strong>' + escapeHtml(f.title) + '</strong>' +
                '<span class="pill ' + f.badgeClass + '">' + escapeHtml(f.badgeText) + '</span>' +
              '</div>' +
              '<div style="font-size:14px;color:var(--muted);">' + escapeHtml(f.summary) + '</div>' +
              '<div class="solve-box">' +
                '<strong>Ways to solve this:</strong>' +
                '<ul>' +
                  '<li><strong>Free self-check:</strong> ' + escapeHtml(f.diyStep) + '</li>' +
                  '<li><strong>Guided system:</strong> ' + escapeHtml(f.toolText) + '<a class="resource-link" href="' + escapeHtml(f.toolUrl) + '" target="_blank" rel="noopener">' + escapeHtml(f.toolName) + '</a>.</li>' +
                '</ul>' +
              '</div>' +
            '</div>'
          );
        }).join("");

        var prompts = buildPrompts(data.scannedUrl);
        document.getElementById("promptsList").innerHTML = prompts.map(function (p, idx) {
          return (
            '<div class="prompt-card">' +
              '<div class="prompt-top">' +
                '<strong style="font-size:14px;">' + escapeHtml(p.title) + '</strong>' +
                '<button type="button" class="btn-copy" data-idx="' + idx + '">Copy Prompt</button>' +
              '</div>' +
              '<pre class="prompt-text" id="promptText_' + idx + '">' + escapeHtml(p.text) + '</pre>' +
            '</div>'
          );
        }).join("");

        document.querySelectorAll(".btn-copy").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var idx = btn.getAttribute("data-idx");
            var txt = document.getElementById("promptText_" + idx).textContent;
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(txt);
            }
            btn.textContent = "Copied!";
            setTimeout(function () { btn.textContent = "Copy Prompt"; }, 1800);
          });
        });

        if (resultsArea) resultsArea.classList.remove("hidden");
      })
      .catch(function (err) {
        if (errorBox) {
          errorBox.textContent = (err && err.message) || "Unable to scan this URL right now.";
          errorBox.classList.remove("hidden");
        }
      })
      .finally(function () {
        scanBtn.disabled = false;
        scanBtn.textContent = "Run Free Scan";
      });

    return false;
  }

  form.addEventListener("submit", startScan);
  scanBtn.addEventListener("click", function (e) {
    if (form.checkValidity && !form.checkValidity()) return;
    startScan(e);
  });
})();
