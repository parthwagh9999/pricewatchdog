const $ = (id) => document.getElementById(id);
let detectedStock = null;
let clearAllArmed = false;
let clearAllTimer = null;

function toast(m) {
  const t = $("toast");
  t.textContent = m;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 1800);
}

function sanitizeHttpUrl(url) {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

function normalizeUrlForMatch(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.href;
  } catch {
    return url.trim();
  }
}

function createSparklineSvg(hist = []) {
  if (!Array.isArray(hist) || hist.length < 2) return null;
  const vals = hist.map((h) => Number(h.p)).filter((n) => Number.isFinite(n));
  if (vals.length < 2) return null;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(0.01, max - min);
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 60},${18 - ((v - min) / span) * 14}`).join(" ");

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "64");
  svg.setAttribute("height", "20");
  svg.setAttribute("viewBox", "0 0 64 20");
  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("fill", "none");
  poly.setAttribute("stroke", "var(--primary)");
  poly.setAttribute("stroke-width", "2");
  poly.setAttribute("points", pts);
  svg.appendChild(poly);
  return svg;
}

function updateFooterLabel(minutes) {
  const hrs = Math.round(Number(minutes) / 60) || 6;
  $("footerInfo").textContent = `Checks every ${hrs}h · Zero Affiliates`;
}

async function render() {
  const { pwItems = [] } = await chrome.storage.local.get("pwItems");
  const list = $("watchList");
  list.textContent = "";

  if (!pwItems.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Open any product page (or paste an https:// URL) and click Watch to track price & restock.";
    list.appendChild(empty);
    return;
  }

  pwItems.forEach((it) => {
    const histPrices = (it.history && it.history.length ? it.history : [{ p: it.price }]).map((h) => h.p);
    const low = Math.min(...histPrices);
    const hit = Number.isFinite(it.target) && it.price <= it.target;

    const row = document.createElement("div");
    row.className = "list-item";

    const left = document.createElement("div");
    left.className = "truncate";
    left.style.flex = "1";

    const tDiv = document.createElement("div");
    tDiv.className = "truncate";
    tDiv.style.fontWeight = "600";
    tDiv.style.cursor = "pointer";
    tDiv.title = it.url || "";
    tDiv.textContent = it.title;
    tDiv.addEventListener("click", () => {
      const safe = sanitizeHttpUrl(it.url);
      if (safe) chrome.tabs.create({ url: safe });
      else toast("Invalid product URL");
    });

    const pDiv = document.createElement("div");
    pDiv.className = "tabular row";
    pDiv.style.justifyContent = "flex-start";
    pDiv.style.gap = "6px";
    pDiv.style.fontSize = "11px";
    pDiv.style.color = hit ? "var(--primary)" : "var(--muted)";

    const priceSpan = document.createElement("span");
    const stockTxt = it.inStock === false ? " · Out of Stock" : it.inStock === true ? " · In Stock" : "";
    priceSpan.textContent = `${it.currency || "$"}${it.price} · Target `;

    const targetBtn = document.createElement("button");
    targetBtn.className = "btn btn-ghost tabular";
    targetBtn.style.padding = "0 4px";
    targetBtn.style.fontSize = "11px";
    targetBtn.style.textDecoration = "underline";
    targetBtn.title = "Click to edit target price";
    targetBtn.textContent = `${it.currency || "$"}${it.target}`;

    const suffixSpan = document.createElement("span");
    suffixSpan.textContent = `${it.price <= low ? " · Low!" : ""}${stockTxt}`;

    targetBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const input = document.createElement("input");
      input.type = "number";
      input.step = "0.01";
      input.value = it.target;
      input.className = "input";
      input.style.cssText = "width:64px;padding:2px 5px;font-size:11px";
      const commit = async () => {
        const val = parseFloat(input.value);
        if (Number.isFinite(val) && val > 0) {
          const store = await chrome.storage.local.get("pwItems");
          const updated = (store.pwItems || []).map((x) => (x.id === it.id ? { ...x, target: val } : x));
          await chrome.storage.local.set({ pwItems: updated });
          toast("Target updated");
        }
        render();
      };
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") commit();
        if (ev.key === "Escape") render();
      });
      input.addEventListener("blur", commit);
      targetBtn.replaceWith(input);
      input.focus();
      input.select();
    });

    pDiv.append(priceSpan, targetBtn, suffixSpan);
    left.append(tDiv, pDiv);

    const right = document.createElement("div");
    right.className = "row";
    right.style.gap = "4px";
    const svg = createSparklineSvg(it.history);
    if (svg) right.appendChild(svg);

    const del = document.createElement("button");
    del.className = "btn btn-ghost";
    del.textContent = "×";
    del.title = "Remove";
    del.style.padding = "2px 6px";
    del.addEventListener("click", async () => {
      const store = await chrome.storage.local.get("pwItems");
      await chrome.storage.local.set({ pwItems: (store.pwItems || []).filter((x) => x.id !== it.id) });
      chrome.runtime.sendMessage({ type: "CLEAR_BADGE" }).catch(() => {});
      render();
    });
    right.appendChild(del);

    row.append(left, right);
    list.appendChild(row);
  });
}

function extractProductFromDom() {
  const parseSmartNumber = (raw) => {
    if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
    if (!raw || typeof raw !== "string") return null;
    let s = raw.replace(/[^\d.,]/g, "").trim();
    if (!s) return null;
    if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) s = s.replace(/,/g, "");
    else if ((s.match(/\./g) || []).length > 1 && !s.includes(",")) s = s.replace(/\./g, "");
    else s = s.replace(/,/g, "");
    const val = parseFloat(s);
    return Number.isFinite(val) && val > 0 ? val : null;
  };
  const currMap = { USD: "$", EUR: "€", GBP: "£", INR: "₹", JPY: "¥", CNY: "¥", CAD: "CA$", AUD: "A$", CHF: "CHF ", KRW: "₩" };
  const toCurr = (v) => {
    if (!v) return null;
    const u = String(v).trim().toUpperCase();
    if (currMap[u]) return currMap[u];
    return /^[$₹€£¥₩]$/.test(v.trim()) ? v.trim() : null;
  };
  const parseAvail = (v) => {
    if (!v) return null;
    const s = String(v).toLowerCase();
    if (/outofstock|out of stock|soldout|sold out|unavailable|discontinued/.test(s)) return false;
    if (/instock|in stock|preorder|limitedavailability/.test(s)) return true;
    return null;
  };

  let price = null;
  let curr = null;
  let inStock = null;

  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
    if (types.some((t) => typeof t === "string" && /product/i.test(t)) && node.offers) {
      const offers = Array.isArray(node.offers) ? node.offers : [node.offers];
      for (const off of offers) {
        if (!off || typeof off !== "object") continue;
        if (price === null) price = parseSmartNumber(off.price ?? off.lowPrice ?? off.highPrice ?? off.priceSpecification?.price);
        if (!curr) curr = toCurr(off.priceCurrency ?? off.priceSpecification?.priceCurrency);
        if (inStock === null) inStock = parseAvail(off.availability);
      }
    }
    if (node["@graph"]) walk(node["@graph"]);
    if (node.mainEntity) walk(node.mainEntity);
  };

  document.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    try { walk(JSON.parse(el.textContent)); } catch {}
  });

  if (price === null) {
    const mEl = document.querySelector('meta[property="product:price:amount"], meta[property="og:price:amount"], meta[name="twitter:data1"]');
    if (mEl?.content) price = parseSmartNumber(mEl.content);
  }
  if (!curr) {
    const cEl = document.querySelector('meta[property="product:price:currency"], meta[property="og:price:currency"]');
    if (cEl?.content) curr = toCurr(cEl.content);
  }
  if (inStock === null) {
    const aEl = document.querySelector('meta[property="product:availability"], meta[property="og:availability"]');
    if (aEl?.content) inStock = parseAvail(aEl.content);
  }

  if (price === null) {
    const selectors = [
      '#corePrice_feature_div .a-price .a-offscreen',
      '#priceblock_ourprice',
      '#priceblock_dealprice',
      '.a-price .a-offscreen',
      '[itemprop="price"]',
      '.price ins .woocommerce-Price-amount',
      '.woocommerce-Price-amount',
      '.price-item--sale',
      '.product__price',
      '[data-product-price]'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const raw = el.getAttribute("content") || el.getAttribute("data-product-price") || el.textContent;
      const p = parseSmartNumber(raw);
      if (p !== null) {
        price = p;
        if (!curr) {
          const sym = (raw || "").match(/[$₹€£¥₩]/);
          if (sym) curr = sym[0];
        }
        break;
      }
    }
  }

  if (inStock === null) {
    const avEl = document.querySelector('#availability, .stock, [itemprop="availability"]');
    if (avEl) inStock = parseAvail(avEl.getAttribute("href") || avEl.getAttribute("content") || avEl.textContent);
  }

  if (price === null) {
    const main = document.querySelector("main, [role='main'], article, #dp-container, .product") || document.body;
    const clone = main ? main.cloneNode(true) : null;
    if (clone) {
      clone.querySelectorAll("header, nav, footer, script, style").forEach((n) => n.remove());
      const txt = (clone.innerText || clone.textContent || "")
        .replace(/(?:free\s+shipping|shipping\s+over|orders?\s+over|save\s+up\s+to)\s*[$₹€£¥]?\s*[\d.,]+/gi, " ")
        .slice(0, 6000);
      const m = txt.match(/([$₹€£¥])\s*([\d.,]+)/);
      if (m) {
        price = parseSmartNumber(m[2]);
        if (!curr) curr = m[1];
      }
    }
  }

  return price !== null || inStock !== null ? { price, curr, inStock } : null;
}

(async () => {
  chrome.runtime.sendMessage({ type: "CLEAR_BADGE" }).catch(() => {});
  const { pwIntervalMin = 360 } = await chrome.storage.local.get("pwIntervalMin");
  $("intervalSelect").value = String([60, 360, 720, 1440].includes(Number(pwIntervalMin)) ? pwIntervalMin : 360);
  updateFooterLabel(pwIntervalMin);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url || "";
  const safeTabUrl = sanitizeHttpUrl(tabUrl);
  $("pUrl").value = safeTabUrl || "";
  $("pTitle").value = safeTabUrl ? (tab?.title || "").slice(0, 80) : "";

  if (safeTabUrl && tab?.id) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractProductFromDom
      });
      if (result) {
        if (result.curr) $("pCurr").value = result.curr;
        if (result.price) {
          $("pPrice").value = result.price;
          $("pTarget").value = Math.round(result.price * 0.85 * 100) / 100;
        }
        detectedStock = result.inStock ?? null;
        if (detectedStock !== null) {
          const badge = $("stockBadge");
          badge.style.display = "inline-flex";
          badge.textContent = detectedStock ? "In Stock" : "Out of Stock";
          badge.className = detectedStock ? "pill" : "pill accent";
        }
      }
    } catch {}
  } else if (tabUrl) {
    toast("Internal page — paste an https:// product URL to watch");
  }

  render();
})();

$("intervalSelect").addEventListener("change", async () => {
  const minutes = Number($("intervalSelect").value);
  await chrome.runtime.sendMessage({ type: "SET_INTERVAL", minutes }).catch(() => {});
  updateFooterLabel(minutes);
  toast(`Check interval set to ${Math.round(minutes / 60)}h`);
});

$("addBtn").addEventListener("click", async () => {
  const title = $("pTitle").value.trim();
  const safeUrl = sanitizeHttpUrl($("pUrl").value);
  const price = parseFloat($("pPrice").value);
  const target = parseFloat($("pTarget").value);

  if (!safeUrl) return toast("Enter a valid http/https product URL");
  if (!title || !Number.isFinite(price) || price <= 0) return toast("Enter title and valid price");

  const normNew = normalizeUrlForMatch(safeUrl);
  const { pwItems = [] } = await chrome.storage.local.get("pwItems");
  const existingIdx = pwItems.findIndex((x) => normalizeUrlForMatch(x.url) === normNew);
  const now = Date.now();
  const targetVal = Number.isFinite(target) && target > 0 ? target : Math.round(price * 0.9 * 100) / 100;

  if (existingIdx >= 0) {
    const existing = pwItems[existingIdx];
    existing.title = title;
    existing.currency = $("pCurr").value.trim() || "$";
    existing.price = price;
    existing.target = targetVal;
    existing.restockAlert = $("pRestock").checked;
    if (detectedStock !== null) existing.inStock = detectedStock;
    existing.history = (existing.history || []).concat([{ t: now, p: price }]).slice(-30);
    existing.lastChecked = now;
    await chrome.storage.local.set({ pwItems });
    toast("Updated watched product!");
  } else {
    pwItems.unshift({
      id: "pw_" + now,
      url: safeUrl,
      title,
      currency: $("pCurr").value.trim() || "$",
      price,
      target: targetVal,
      inStock: detectedStock,
      restockAlert: $("pRestock").checked,
      history: [{ t: now, p: price }],
      lastChecked: now
    });
    await chrome.storage.local.set({ pwItems });
    toast("Watching product!");
  }
  chrome.runtime.sendMessage({ type: "CLEAR_BADGE" }).catch(() => {});
  render();
});

$("checkBtn").addEventListener("click", async () => {
  toast("Checking stores...");
  const res = await chrome.runtime.sendMessage({ type: "CHECK_NOW" }).catch(() => null);
  toast(res?.dropped ? `${res.dropped} alert(s) triggered!` : "Prices & stock refreshed");
  render();
});

$("clearHistBtn").addEventListener("click", async () => {
  const { pwItems = [] } = await chrome.storage.local.get("pwItems");
  if (!pwItems.length) return toast("Watchlist is empty");
  const updated = pwItems.map((it) => ({ ...it, history: [{ t: Date.now(), p: it.price }] }));
  await chrome.storage.local.set({ pwItems: updated });
  toast("Price history cleared");
  render();
});

$("clearAllBtn").addEventListener("click", async () => {
  const { pwItems = [] } = await chrome.storage.local.get("pwItems");
  if (!pwItems.length) return toast("Watchlist already empty");
  if (!clearAllArmed) {
    clearAllArmed = true;
    $("clearAllBtn").textContent = "Confirm Clear?";
    $("clearAllBtn").style.color = "#DC2626";
    clearTimeout(clearAllTimer);
    clearAllTimer = setTimeout(() => {
      clearAllArmed = false;
      $("clearAllBtn").textContent = "Clear All";
      $("clearAllBtn").style.color = "";
    }, 3000);
    return;
  }
  clearAllArmed = false;
  clearTimeout(clearAllTimer);
  $("clearAllBtn").textContent = "Clear All";
  $("clearAllBtn").style.color = "";
  await chrome.storage.local.set({ pwItems: [] });
  chrome.runtime.sendMessage({ type: "CLEAR_BADGE" }).catch(() => {});
  toast("Watchlist cleared");
  render();
});

$("expBtn").addEventListener("click", async () => {
  const { pwItems = [] } = await chrome.storage.local.get("pwItems");
  const csv = "Title,Currency,Price,Target,InStock,URL\n" + pwItems.map((i) =>
    `"${(i.title || "").replace(/"/g, '""')}",${i.currency || "$"},${i.price},${i.target},${i.inStock === false ? "OutOfStock" : i.inStock === true ? "InStock" : "Unknown"},"${(i.url || "").replace(/"/g, '""')}"`
  ).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "pricewatchdog.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Exported CSV!");
});

$("expJsonBtn").addEventListener("click", async () => {
  const { pwItems = [] } = await chrome.storage.local.get("pwItems");
  const url = URL.createObjectURL(new Blob([JSON.stringify(pwItems, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "pricewatchdog.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Exported JSON!");
});
