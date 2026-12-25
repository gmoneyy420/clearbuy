(() => {
  "use strict";

  const form = document.getElementById("verdict-form");
  const queryInput = document.getElementById("query-input");
  const variantInput = document.getElementById("variant-input");
  const submitBtn = document.getElementById("submit-btn");
  const inlineError = document.getElementById("inline-error");
  const progressBox = document.getElementById("progress-box");
  const progressStep = document.getElementById("progress-step");
  const progressElapsed = document.getElementById("progress-elapsed");
  const errorSection = document.getElementById("error-section");
  const errorMessage = document.getElementById("error-message");
  const retryBtn = document.getElementById("retry-btn");
  const verdictCard = document.getElementById("verdict-card");

  const STEPS = [
    "Identifying product…",
    "Collecting recent opinions…",
    "Checking for sponsored posts…"
  ];

  const VERDICT_LABELS = {
    favorable: "Looks favorable",
    mixed: "Mixed opinions",
    mostly_negative: "Mostly negative",
    insufficient_coverage: "Not enough independent coverage"
  };

  const MATCH_STATUS_LABELS = {
    exact: "Exact match",
    ambiguous: "Input points to more than one variant",
    mismatch: "Variant unclear — please confirm",
    unknown: "Variant unclear — please confirm"
  };

  const PRICE_POSITION_LABELS = {
    below_list: "Below list price",
    near_list: "Near list price",
    above_list: "Above list price",
    unknown: "Not enough price data"
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function formatDateYmd(iso) {
    if (!iso) return "date unknown";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "date unknown";
    return d.toISOString().slice(0, 10);
  }

  function formatTimestampCtAndIso(iso) {
    if (!iso) return "unknown";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    try {
      const ct = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Chicago",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      }).format(d);
      return ct + " CT (" + d.toISOString() + ")";
    } catch {
      return d.toISOString();
    }
  }

  function formatPrice(amount, currency) {
    if (typeof amount !== "number") return "N/A";
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currency || "USD"
      }).format(amount);
    } catch {
      return (currency || "USD") + " " + amount.toFixed(2);
    }
  }

  function createSafeExternalLink(href, label) {
    const a = document.createElement("a");
    a.className = "tap-link";
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    return a;
  }

  function renderCard(card) {
    verdictCard.innerHTML = "";
    verdictCard.hidden = false;
    errorSection.hidden = true;

    // 1. Sample-data banner (fixture mode only)
    if (card.data_mode === "fixture") {
      verdictCard.appendChild(
        el("div", "sample-banner", "Sample data — showing recorded local fixture results, not live web lookups.")
      );
    }

    // Top thin-coverage badge when coverage is thin
    if (card.coverage.level === "thin") {
      verdictCard.appendChild(el("div", "badge badge-thin", card.coverage.badge_text));
    }

    // 2. Verdict line
    const verdictSec = el("section", "card-section");
    verdictSec.setAttribute("data-section", "verdict");
    verdictSec.appendChild(
      el("h2", "verdict-heading", VERDICT_LABELS[card.verdict.label] || card.verdict.label)
    );
    if (card.coverage.level !== "thin") {
      const badgeClass = card.coverage.level === "good" ? "badge badge-good" : "badge badge-limited";
      verdictSec.appendChild(el("div", badgeClass, card.coverage.badge_text));
    }
    verdictSec.appendChild(el("p", "", card.verdict.summary));
    verdictCard.appendChild(verdictSec);

    // 3. Product identity block
    const idSec = el("section", "card-section");
    idSec.setAttribute("data-section", "identity");
    idSec.appendChild(el("h2", "", "Product identity"));
    const idList = el("ul", "meta-list");
    idList.appendChild(el("li", "", "Brand: " + (card.identity.brand || "Unknown")));
    idList.appendChild(el("li", "", "Model: " + (card.identity.model || "Unknown")));
    if (card.identity.sku) {
      idList.appendChild(el("li", "", "SKU: " + card.identity.sku));
    }
    if (card.identity.variant && card.identity.variant.name) {
      idList.appendChild(el("li", "", "Version: " + card.identity.variant.name));
    }
    idList.appendChild(
      el("li", "", "Match status: " + (MATCH_STATUS_LABELS[card.identity.match_status] || card.identity.match_status))
    );
    idSec.appendChild(idList);

    for (const note of card.identity.match_notes || []) {
      idSec.appendChild(el("p", "item-meta", note));
    }

    if (card.identity.variant_options && card.identity.variant_options.length > 0) {
      idSec.appendChild(el("p", "", "Please confirm which version you are buying:"));
      const chipWrap = el("div", "");
      for (const opt of card.identity.variant_options) {
        const btn = el("button", "variant-chip", opt);
        btn.type = "button";
        btn.addEventListener("click", () => {
          variantInput.value = opt;
          runCheck();
        });
        chipWrap.appendChild(btn);
      }
      idSec.appendChild(chipWrap);
    }
    verdictCard.appendChild(idSec);

    const sourcesById = new Map();
    for (const s of card.sources || []) {
      sourcesById.set(s.source_id, s);
    }

    // 4. What people liked / What people complained about
    const highlightsSec = el("section", "card-section");
    highlightsSec.setAttribute("data-section", "highlights");

    highlightsSec.appendChild(el("h2", "", "What people liked"));
    if (card.liked && card.liked.length > 0) {
      const ul = el("ul", "bullet-list");
      for (const b of card.liked) {
        const src = sourcesById.get(b.source_id);
        const li = el("li", "bullet-item");
        li.appendChild(el("p", "", b.text));
        if (src) {
          li.appendChild(
            el("div", "item-meta", src.platform + " · " + formatDateYmd(src.published_at))
          );
          li.appendChild(createSafeExternalLink(src.url, "Source"));
        }
        ul.appendChild(li);
      }
      highlightsSec.appendChild(ul);
    } else {
      highlightsSec.appendChild(el("p", "item-meta", "No positive excerpts available from counted sources."));
    }

    highlightsSec.appendChild(el("h2", "", "What people complained about"));
    if (card.complaints && card.complaints.length > 0) {
      const ul = el("ul", "bullet-list");
      for (const b of card.complaints) {
        const src = sourcesById.get(b.source_id);
        const li = el("li", "bullet-item");
        li.appendChild(el("p", "", b.text));
        if (src) {
          li.appendChild(
            el("div", "item-meta", src.platform + " · " + formatDateYmd(src.published_at))
          );
          li.appendChild(createSafeExternalLink(src.url, "Source"));
        }
        ul.appendChild(li);
      }
      highlightsSec.appendChild(ul);
    } else {
      highlightsSec.appendChild(el("p", "item-meta", "No complaint excerpts available from counted sources."));
    }
    verdictCard.appendChild(highlightsSec);

    // 5. Opinions list (counted sources, newest first)
    const counted = (card.sources || []).filter((s) => s.disposition === "counted");
    const opinionsSec = el("section", "card-section");
    opinionsSec.setAttribute("data-section", "opinions");
    opinionsSec.appendChild(el("h2", "", "Independent opinions (" + counted.length + ")"));
    if (counted.length === 0) {
      opinionsSec.appendChild(el("p", "item-meta", "No independent sources matched all criteria."));
    } else {
      const ul = el("ul", "opinions-list");
      for (const s of counted) {
        const li = el("li", "opinion-item");
        li.appendChild(createSafeExternalLink(s.url, s.title));
        li.appendChild(
          el(
            "div",
            "item-meta",
            s.platform +
              (s.community_or_channel ? " (" + s.community_or_channel + ")" : "") +
              " · " +
              formatDateYmd(s.published_at) +
              " · Variant: " +
              s.variant_match +
              " · Sentiment: " +
              s.sentiment
          )
        );
        ul.appendChild(li);
      }
      opinionsSec.appendChild(ul);
    }
    verdictCard.appendChild(opinionsSec);

    // 6. Flagged or excluded sources (collapsed by default)
    const flaggedOrExcluded = (card.sources || []).filter((s) => s.disposition !== "counted");
    const flaggedSec = el("section", "card-section");
    flaggedSec.setAttribute("data-section", "flagged");
    const details = document.createElement("details");
    const summary = el(
      "summary",
      "tap-target",
      "Flagged or excluded sources (" + flaggedOrExcluded.length + ")"
    );
    details.appendChild(summary);

    if (flaggedOrExcluded.length === 0) {
      details.appendChild(el("p", "item-meta", "No sources were flagged or excluded."));
    } else {
      const ul = el("ul", "excluded-list");
      for (const s of flaggedOrExcluded) {
        const li = el("li", "excluded-item");
        li.appendChild(createSafeExternalLink(s.url, s.title));
        const dispLabel =
          s.disposition === "shown_not_counted" ? "Shown, not counted" : "Excluded from verdict";
        li.appendChild(
          el(
            "div",
            "item-meta",
            dispLabel + " · " + formatDateYmd(s.published_at) + " · " + s.platform
          )
        );

        const reasonUl = el("ul", "reason-list");
        for (const r of (s.sponsor && s.sponsor.rules) || []) {
          reasonUl.appendChild(
            el("li", "", r.rule_id + ": " + r.reason + " (matched: " + r.matched_text + ")")
          );
        }
        for (const code of s.disposition_reasons || []) {
          if (code === "SPONSORED" && s.sponsor && s.sponsor.rules && s.sponsor.rules.length > 0) {
            continue;
          }
          reasonUl.appendChild(el("li", "", "Reason: " + code));
        }
        li.appendChild(reasonUl);
        ul.appendChild(li);
      }
      details.appendChild(ul);
    }
    flaggedSec.appendChild(details);
    verdictCard.appendChild(flaggedSec);

    // 7. Price context (zero outbound buy/affiliate links)
    const priceSec = el("section", "card-section");
    priceSec.setAttribute("data-section", "price");
    priceSec.appendChild(el("h2", "", "Price context"));
    const pc = card.price_context;
    if (pc.status === "unavailable") {
      priceSec.appendChild(el("p", "", "No price found for this product."));
    } else {
      const pList = el("ul", "meta-list");
      if (pc.observed_price !== null) {
        pList.appendChild(el("li", "", "Observed price: " + formatPrice(pc.observed_price, pc.currency)));
      }
      if (pc.list_price !== null) {
        const kind = pc.list_price_kind === "msrp" ? "MSRP" : "List price";
        pList.appendChild(el("li", "", kind + ": " + formatPrice(pc.list_price, pc.currency)));
      }
      if (pc.observed_at) {
        pList.appendChild(el("li", "", "Observed at: " + formatTimestampCtAndIso(pc.observed_at)));
      }
      pList.appendChild(
        el("li", "", "Price position: " + (PRICE_POSITION_LABELS[pc.position] || pc.position))
      );
      priceSec.appendChild(pList);
    }
    priceSec.appendChild(el("p", "price-note", pc.note));
    verdictCard.appendChild(priceSec);

    // 8. Source status footer
    const statusSec = el("section", "card-section");
    statusSec.setAttribute("data-section", "source-status");
    statusSec.appendChild(el("h2", "", "Sources checked"));
    const stList = el("ul", "meta-list");
    for (const st of card.source_status || []) {
      stList.appendChild(
        el("li", "", st.collector + ": " + st.status + (st.note ? " — " + st.note : ""))
      );
    }
    stList.appendChild(el("li", "", "Card generated: " + formatTimestampCtAndIso(card.generated_at)));
    statusSec.appendChild(stList);
    verdictCard.appendChild(statusSec);
  }

  async function runCheck() {
    inlineError.hidden = true;
    inlineError.textContent = "";
    errorSection.hidden = true;

    const query = queryInput.value;
    const variantHint = variantInput.value.trim();

    submitBtn.disabled = true;
    progressBox.hidden = false;
    let stepIndex = 0;
    const startedAt = Date.now();
    progressStep.textContent = STEPS[0];
    progressElapsed.textContent = "0.0s";

    const tickTimer = setInterval(() => {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      progressElapsed.textContent = elapsedSec.toFixed(1) + "s";
      stepIndex = Math.min(STEPS.length - 1, Math.floor(elapsedSec / 0.8));
      progressStep.textContent = STEPS[stepIndex];
    }, 150);

    const controller = new AbortController();
    const clientTimeout = setTimeout(() => controller.abort(), 20000);

    try {
      const payload = { query };
      if (variantHint) payload.variant_hint = variantHint;

      const res = await fetch("/api/v1/verdict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errCode = data && data.error ? data.error.code : "INTERNAL";
        const errMsg =
          data && data.error && data.error.message
            ? data.error.message
            : "Could not build a verdict card. Please try again.";
        if (errCode === "INVALID_INPUT") {
          inlineError.textContent = errMsg;
          inlineError.hidden = false;
        } else {
          verdictCard.hidden = true;
          errorMessage.textContent = errMsg;
          errorSection.hidden = false;
        }
        return;
      }

      renderCard(data.card);
    } catch (err) {
      verdictCard.hidden = true;
      if (err && err.name === "AbortError") {
        errorMessage.textContent = "This is taking longer than usual. Please try again.";
      } else {
        errorMessage.textContent = "Network error while checking this product. Please try again.";
      }
      errorSection.hidden = false;
    } finally {
      clearInterval(tickTimer);
      clearTimeout(clientTimeout);
      progressBox.hidden = true;
      submitBtn.disabled = false;
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    runCheck();
  });

  retryBtn.addEventListener("click", () => {
    runCheck();
  });
})();
