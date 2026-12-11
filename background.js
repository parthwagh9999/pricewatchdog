// PriceWatchdog — Background Price & Restock Checker

function parseSmartNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (!raw || typeof raw !== "string") return null;
  let s = raw.replace(/[^\d.,]/g, "").trim();
  if (!s) return null;
  // European: 1.299,00 or 1.299,9
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    // Simple comma decimal: 49,99
    s = s.replace(",", ".");
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) {
    // US thousands: 1,299.99
    s = s.replace(/,/g, "");
  } else {
    // Fallback: if multiple dots and no comma, strip dots; otherwise strip commas
    if ((s.match(/\./g) || []).length > 1 && !s.includes(",")) {
      s = s.replace(/\./g, "");
    } else {
      s = s.replace(/,/g, "");
    }
  }
  const val = parseFloat(s);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function currencySymbol(codeOrSym) {
  if (!codeOrSym) return null;
  const c = String(codeOrSym).trim().toUpperCase();
  const map = {
    USD: "$", EUR: "€", GBP: "£", INR: "₹", JPY: "¥", CNY: "¥",
    CAD: "CA$", AUD: "A$", CHF: "CHF ", KRW: "₩", BRL: "R$", MXN: "MX$"
  };
  if (map[c]) return map[c];
  if (/^[$₹€£¥₩]$/.test(codeOrSym.trim())) return codeOrSym.trim();
  return null;
}

function parseAvailabilityStr(val) {
  if (!val) return null;
  const s = String(val).toLowerCase();
  if (/outofstock|out_of_stock|out of stock|soldout|sold out|discontinued|unavailable/.test(s)) return false;
  if (/instock|in_stock|in stock|preorder|pre_order|limitedavailability|onlineonly/.test(s)) return true;
  return null;
}

function walkJsonLdProducts(node, out) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkJsonLdProducts(item, out);
    return;
  }
  const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
  const isProduct = types.some((t) => typeof t === "string" && /product/i.test(t));
  if (isProduct && node.offers) {
    const offers = Array.isArray(node.offers) ? node.offers : [node.offers];
    for (const off of offers) {
      if (!off || typeof off !== "object") continue;
      const p = parseSmartNumber(off.price ?? off.lowPrice ?? off.highPrice ?? off.priceSpecification?.price);
      const curr = currencySymbol(off.priceCurrency ?? off.priceSpecification?.priceCurrency);
      const avail = parseAvailabilityStr(off.availability);
      if (p !== null || avail !== null) out.push({ price: p, currency: curr, inStock: avail });
    }
  }
  if (node["@graph"]) walkJsonLdProducts(node["@graph"], out);
  if (node.mainEntity) walkJsonLdProducts(node.mainEntity, out);
}

function extractMetaContent(html, attrNames, keyNames) {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    let matchedKey = false;
    for (const attr of attrNames) {
      for (const key of keyNames) {
        const rx = new RegExp(`${attr}=["']${key}["']`, "i");
        if (rx.test(tag)) { matchedKey = true; break; }
      }
      if (matchedKey) break;
    }
    if (!matchedKey) continue;
    const cm = tag.match(/\bcontent=["']([^"']+)["']/i);
    if (cm && cm[1]) return cm[1].trim();
  }
  return null;
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

function parseProductFromHtml(html) {
  let price = null;
  let currency = null;
  let inStock = null;

  // 1. JSON-LD
  const ldMatches = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  const candidates = [];
  for (const m of ldMatches) {
    const inner = m.replace(/^<script[^>]*>|<\/script>$/gi, "").trim();
    if (!inner) continue;
    try {
      const parsed = JSON.parse(inner);
      walkJsonLdProducts(parsed, candidates);
    } catch {
      // Fallback regex inside malformed JSON-LD
      const pm = inner.match(/"(?:lowPrice|price)"\s*:\s*"?([\d.,]+)"?/i);
      const am = inner.match(/"availability"\s*:\s*"([^"]+)"/i);
      const p = pm ? parseSmartNumber(pm[1]) : null;
      const a = am ? parseAvailabilityStr(am[1]) : null;
      if (p !== null || a !== null) candidates.push({ price: p, currency: null, inStock: a });
    }
  }
  if (candidates.length) {
    const withPrice = candidates.find((c) => c.price !== null) || candidates[0];
    price = withPrice.price ?? null;
    currency = withPrice.currency ?? null;
    const withStock = candidates.find((c) => c.inStock !== null);
    if (withStock) inStock = withStock.inStock;
  }

  // 2. Meta tags (any attribute order)
  if (price === null) {
    const ogPrice = extractMetaContent(
      html,
      ["property", "name"],
      ["product:price:amount", "og:price:amount", "twitter:data1"]
    );
    if (ogPrice) price = parseSmartNumber(ogPrice);
  }
  if (!currency) {
    const ogCurr = extractMetaContent(
      html,
      ["property", "name"],
      ["product:price:currency", "og:price:currency"]
    );
    if (ogCurr) currency = currencySymbol(ogCurr);
  }
  if (inStock === null) {
    const ogAvail = extractMetaContent(
      html,
      ["property", "name"],
      ["product:availability", "og:availability"]
    );
    if (ogAvail) inStock = parseAvailabilityStr(ogAvail);
  }

  // 3. Microdata [itemprop="price"] & Amazon/Shopify/WooCommerce HTML patterns
  if (price === null) {
    const itemPropMatch =
      html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i) ||
      html.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i) ||
      html.match(/itemprop=["']price["'][^>]*>([^<]+)</i);
    if (itemPropMatch) price = parseSmartNumber(itemPropMatch[1]);
  }
  if (price === null) {
    const storePatterns = [
      /id=["']priceblock_(?:ourprice|dealprice|saleprice)["'][^>]*>([^<]+)</i,
      /class=["'][^"']*a-price[^"']*["'][^>]*>[\s\S]{0,200}?class=["']a-offscreen["'][^>]*>([^<]+)</i,
      /class=["'][^"']*woocommerce-Price-amount[^"']*["'][^>]*>(?:<bdi>)?([^<]+)/i,
      /data-product-price=["']([^"']+)["']/i,
      /class=["'][^"']*price-item--sale[^"']*["'][^>]*>([^<]+)</i
    ];
    for (const rx of storePatterns) {
      const m = html.match(rx);
      if (m && m[1]) {
        const p = parseSmartNumber(m[1]);
        if (p !== null) {
          price = p;
          if (!currency) {
            const sym = m[1].match(/[$₹€£¥₩]/);
            if (sym) currency = sym[0];
          }
          break;
        }
      }
    }
  }

  // 4. Stock fallback on Amazon/WooCommerce text snippets
  if (inStock === null) {
    if (/id=["']availability["'][^>]*>[\s\S]{0,240}?(currently unavailable|out of stock)/i.test(html) ||
        /class=["'][^"']*stock\s+out-of-stock/i.test(html)) {
      inStock = false;
    } else if (/id=["']availability["'][^>]*>[\s\S]{0,240}?in stock/i.test(html) ||
               /class=["'][^"']*stock\s+in-stock/i.test(html)) {
      inStock = true;
    }
  }

  // 5. Last-resort visible text regex skipping nav/header/shipping promos
  if (price === null) {
    const cleanText = stripTags(html)
      .replace(/(?:free\s+shipping|shipping\s+over|orders?\s+over|save\s+up\s+to)\s*[$₹€£¥]?\s*[\d.,]+/gi, " ")
      .slice(0, 8000);
    const m = cleanText.match(/([$₹€£¥])\s*([\d.,]+)/);
    if (m) {
      price = parseSmartNumber(m[2]);
      if (!currency) currency = m[1];
    }
  }

  return { price, currency, inStock };
}

function sanitizeHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

async function ensureAlarm() {
  const { pwIntervalMin = 360 } = await chrome.storage.local.get("pwIntervalMin");
  const periodInMinutes = [60, 360, 720, 1440].includes(Number(pwIntervalMin)) ? Number(pwIntervalMin) : 360;
  await chrome.alarms.clear("pw_check");
  chrome.alarms.create("pw_check", { periodInMinutes });
}

async function checkAllItems() {
  const { pwItems = [], pwNotifMap = {} } = await chrome.storage.local.get(["pwItems", "pwNotifMap"]);
  let alerts = 0;
  for (const item of pwItems) {
    const safeUrl = sanitizeHttpUrl(item.url);
    if (!safeUrl) continue;
    try {
      const res = await fetch(safeUrl, { credentials: "omit" });
      if (!res.ok) continue;
      const html = await res.text();
      const parsed = parseProductFromHtml(html);
      const prevStock = item.inStock;
      item.lastChecked = Date.now();

      if (parsed.inStock !== null) {
        item.inStock = parsed.inStock;
        if (item.restockAlert !== false && prevStock === false && parsed.inStock === true) {
          alerts++;
          const nid = `${item.id}_restock_${Date.now()}`;
          pwNotifMap[nid] = safeUrl;
          chrome.notifications.create(nid, {
            type: "basic",
            iconUrl: "icons/icon128.png",
            title: "Restock Alert: Back in Stock!",
            message: `${item.title} is available again.`
          });
        }
      }

      if (parsed.price !== null) {
        item.price = parsed.price;
        if (parsed.currency && !item.currency) item.currency = parsed.currency;
        item.history = (item.history || []).concat([{ t: Date.now(), p: parsed.price }]).slice(-30);
        if (item.target && parsed.price <= item.target) {
          alerts++;
          const nid = `${item.id}_drop_${Date.now()}`;
          pwNotifMap[nid] = safeUrl;
          chrome.notifications.create(nid, {
            type: "basic",
            iconUrl: "icons/icon128.png",
            title: `Price Drop Alert: ${item.currency || "$"}${parsed.price}`,
            message: `${item.title} hit your target of ${item.currency || "$"}${item.target}!`
          });
        }
      }
    } catch {}
  }

  // Keep notification map bounded
  const keys = Object.keys(pwNotifMap);
  if (keys.length > 50) {
    for (const k of keys.slice(0, keys.length - 50)) delete pwNotifMap[k];
  }

  await chrome.storage.local.set({ pwItems, pwNotifMap });
  await chrome.action.setBadgeText({ text: alerts ? String(alerts) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#059669" });
  return alerts;
}

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  checkAllItems();
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "pw_check") checkAllItems();
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  const { pwNotifMap = {}, pwItems = [] } = await chrome.storage.local.get(["pwNotifMap", "pwItems"]);
  let targetUrl = pwNotifMap[notificationId];
  if (!targetUrl) {
    const baseId = notificationId.split("_drop_")[0].split("_restock_")[0];
    targetUrl = pwItems.find((i) => i.id === baseId)?.url;
  }
  const safe = sanitizeHttpUrl(targetUrl);
  if (safe) chrome.tabs.create({ url: safe });
  chrome.notifications.clear(notificationId);
  chrome.action.setBadgeText({ text: "" });
});

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg.type === "CHECK_NOW") {
    checkAllItems().then((d) => sendResponse({ dropped: d }));
    return true;
  }
  if (msg.type === "SET_INTERVAL") {
    chrome.storage.local.set({ pwIntervalMin: msg.minutes }).then(() => ensureAlarm()).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "CLEAR_BADGE") {
    chrome.action.setBadgeText({ text: "" }).then(() => sendResponse({ ok: true }));
    return true;
  }
});
