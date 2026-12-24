// Reads each source page, checks the model and currency, then writes public/data/prices.json.
// Usage: node scripts/update-prices.mjs [--only product-id-or-family | dji]
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { RANGES, objectAt, parseRange, sameGeneration, slug } from "./apple-ranges.mjs";
import { products as listed } from "./catalog.mjs";
import { familyChoices } from "./choices.mjs";
import { oddPrices } from "./price-check.mjs";
import { DJI_ALIASES, DJI_EXTRAS, DJI_FAMILIES, DJI_SHOPS, comboName, parseDjiShop, parseDjiStore } from "./dji-ranges.mjs";
import { SHOP_FEEDS, bigCameraPage, djiKey, parseBigCamera, parseFeed, pickItem } from "./shop-feeds.mjs";

const run = promisify(execFile);
const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const OUT = at("public/data/prices.json");
const CURRENCY = { in: "INR", jp: "JPY", id: "IDR", cn: "CNY", my: "MYR", ae: "AED", th: "THB", vn: "VND", us: "USD" };
const APPLE = {
  in: "www.apple.com/in", jp: "www.apple.com/jp", cn: "www.apple.com.cn", my: "www.apple.com/my",
  ae: "www.apple.com/ae", th: "www.apple.com/th", vn: "www.apple.com/vn",
  us: "www.apple.com",
};
const MAX_CHANGE = 0.4; // a bigger jump needs a human check
const HOST_DELAY_MS = 1500;
const KEEP_DAYS = 30; // how long to keep an Apple price that can no longer be read
const refusedHosts = new Set();
const lastRequest = new Map();
const cache = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getPage(url, transport) {
  if (cache.has(url)) return cache.get(url);
  const { host, protocol } = new URL(url);
  if (protocol !== "https:") throw new Error("only https sources are allowed");
  if (refusedHosts.has(host)) throw new Error("skipped: this site refused an earlier request");
  await sleep(Math.max(0, (lastRequest.get(host) ?? 0) + HOST_DELAY_MS - Date.now()));
  lastRequest.set(host, Date.now());

  let status, text, finalUrl;
  if (transport === "curl") {
    // Some sites send an incomplete certificate chain that Node rejects. curl still verifies TLS.
    const { stdout } = await run("curl", ["-sSL", "--proto", "=https", "--proto-redir", "=https",
      "--max-time", "30", "-w", "\n%{http_code} %{url_effective}", url], { maxBuffer: 30e6 });
    const cut = stdout.lastIndexOf("\n");
    text = stdout.slice(0, cut);
    const info = stdout.slice(cut + 1).trim();
    status = Number(info.slice(0, 3));
    finalUrl = info.slice(4);
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    status = response.status;
    finalUrl = response.url;
    text = await response.text();
  }

  // Respect refusals: do not retry or work around them.
  if ([401, 403, 429].includes(status)) refusedHosts.add(host);
  if (status !== 200) throw new Error(`HTTP ${status}`);
  const page = { text, finalUrl };
  cache.set(url, page);
  return page;
}

function jsonLdProducts(html) {
  const found = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    if ([].concat(node["@type"]).includes("Product")) found.push(node);
    Object.values(node).forEach(walk);
  };
  for (const match of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    // Some shops leave raw line breaks inside JSON text. Spaces are a safe replacement.
    try { walk(JSON.parse(match[1].replace(/\p{Cc}/gu, " ").trim())); } catch { /* skip broken blocks */ }
  }
  return found;
}

function stockFrom(value = "") {
  if (/InStock|LimitedAvailability/i.test(value)) return true;
  if (/OutOfStock|Discontinued|SoldOut/i.test(value)) return false;
  return null;
}

// Reads a range once for each country and remembers the result, including an error.
const ranges = new Map();
function readRange(country, range) {
  const key = `${country}|${range.path}`;
  if (!ranges.has(key)) {
    ranges.set(key, (async () => {
      const url = `https://${APPLE[country]}/shop/${range.path}`;
      let page;
      try { page = await getPage(url); } catch (error) {
        if (error.message === "HTTP 404") return new Map(); // not sold in this country
        throw error;
      }
      cache.delete(url); // these pages are large
      // If Apple sends us to a different page, this range isn't sold here.
      if (!new URL(page.finalUrl).pathname.endsWith(`/shop/${range.path}`)) return new Map();
      const currency = country === "cn" ? "CNY" : page.text.match(/"priceCurrency":"([A-Z]{3})"/)?.[1];
      const models = parseRange(range, page.text, jsonLdProducts(page.text));
      if (models.size === 0) throw new Error("no models found, so the page may have changed");
      for (const model of models.values()) Object.assign(model, { currency, url: page.finalUrl });
      return models;
    })());
  }
  return ranges.get(key);
}

// DJI pages are read once too, and the result (or the error) is remembered.
const djiPages = new Map();
const rememberDji = (key, read) => {
  if (!djiPages.has(key)) djiPages.set(key, read());
  return djiPages.get(key);
};

// Reads a shop's whole product list, one page at a time.
async function readProductList(base, maxPages) {
  const all = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const url = `${base}/products.json?limit=250&page=${page}`;
    const { products: part } = JSON.parse((await getPage(url)).text);
    cache.delete(url); // these lists are large
    all.push(...part);
    if (part.length < 250) return all;
  }
  throw new Error(`more than ${maxPages} pages, so the list may be incomplete`);
}

const readDjiShop = (country) => rememberDji(country, async () => {
  const { base } = DJI_SHOPS[country];
  const all = await readProductList(base, 10);
  const combos = parseDjiShop(all);
  // The list doesn't give the currency, so check it on one product page.
  const [first] = combos.values();
  if (!first) throw new Error("no products found, so the shop may have changed");
  const { product } = JSON.parse((await getPage(`${base}/products/${first.handle}.json`)).text);
  for (const combo of combos.values()) {
    combo.currency = product.variants[0].price_currency;
    combo.url = `${base}/products/${combo.handle}?variant=${combo.variantId}`;
  }
  return combos;
});

const readDjiStore = (country, handle) => rememberDji(`${country}|${handle}`, async () => {
  // set_region matters: without it DJI can switch to the US store.
  const region = `?set_region=${country.toUpperCase()}`;
  const url = `https://store.dji.com/${country}/product/${handle}${region}`;
  let page;
  try { page = await getPage(url); } catch (error) {
    if (error.message === "HTTP 404") return new Map(); // not sold in this country
    throw error;
  }
  cache.delete(url);
  const { host, pathname } = new URL(page.finalUrl);
  if (host !== "store.dji.com" || pathname !== `/${country}/product/${handle}`) return new Map();
  const currency = page.text.match(/"priceCurrency":"([A-Z]{3})"/)?.[1];
  const combos = parseDjiStore(page.text, objectAt);
  if (combos.size === 0) throw new Error("no combos found, so the page may have changed");
  for (const combo of combos.values()) {
    Object.assign(combo, { currency, url: `https://store.dji.com/${country}/product/${combo.slug}${region}` });
  }
  return combos;
});

// Reads a shop from shop-feeds.mjs once and remembers it, including an error.
const feeds = new Map();
function readFeed({ base, djiNames }) {
  if (!feeds.has(base)) {
    feeds.set(base, (async () => {
      const items = parseFeed(await readProductList(base, 40), djiNames);
      // The list doesn't give the currency, so check it on one product page.
      const [first] = items.values();
      if (!first) throw new Error("no products found, so the shop may have changed");
      const { product } = JSON.parse((await getPage(`${base}/products/${first[0].handle}.json`)).text);
      return { items, currency: product.variants[0].price_currency };
    })());
  }
  return feeds.get(base);
}

// The codes of one product in one country: its barcode, or the first part of its Apple codes.
async function codesFor(product, country) {
  if (product.barcode) return [product.barcode];
  const codes = new Set();
  for (const source of product.sources.filter((s) => s.country === country)) {
    if (source.type === "apple") codes.add(source.sku.slice(0, 5));
    if (source.type !== "range") continue;
    try {
      const models = await readRange(country, source.range);
      if (!sameGeneration(source.range.category, source.key, models, await readRange("us", source.range))) continue;
      for (const base of models.get(source.key)?.bases ?? []) codes.add(base);
    } catch { /* Apple's page couldn't be read, which is already logged */ }
  }
  return [...codes];
}

const readBigCamera = (name) => rememberDji(`bigcamera|${name}`, async () => {
  const url = bigCameraPage(name);
  let page;
  try { page = await getPage(url); } catch (error) {
    if (error.message === "HTTP 404") return new Map(); // not sold there
    throw error;
  }
  cache.delete(url);
  const currency = page.text.match(/product:price:currency" content="([A-Z]{3})"/)?.[1];
  const combos = parseBigCamera(name, page.text);
  for (const combo of combos.values()) Object.assign(combo, { currency, url });
  return combos;
});

const readers = {
  async bigcamera(source) {
    const combo = (await readBigCamera(source.name)).get(source.key);
    if (!combo) throw new Error("this combo is no longer on the page");
    return { ...combo, inStock: null };
  },

  async feed(source) {
    const { items, currency } = await readFeed(source.shop);
    const item = pickItem(items, source.codes);
    if (!item) throw new Error("this code is no longer in the shop's list");
    return { price: item.price, currency, inStock: item.inStock, code: item.sku,
      url: `${source.shop.base}/products/${encodeURIComponent(decodeURIComponent(item.handle))}?variant=${item.variantId}` };
  },

  async dji(source) {
    const combos = source.country in DJI_SHOPS
      ? await readDjiShop(source.country) : await readDjiStore(source.country, source.handle);
    const ean = [source.ean, DJI_ALIASES[source.ean]].find((code) => combos.has(code));
    if (!ean) throw new Error("this barcode is no longer on the page");
    const { price, currency, inStock, url } = combos.get(ean);
    return { price, currency, inStock, url, code: ean };
  },

  async range(source) {
    const models = await readRange(source.country, source.range);
    const model = models.get(source.key);
    if (!model) throw new Error("this model is no longer on the page");
    if (model.error) throw new Error(model.error);
    if (!sameGeneration(source.range.category, source.key, models, await readRange("us", source.range))) {
      throw new Error("its code doesn't match the US model, so it may be another generation");
    }
    const url = model.sku ? `https://${APPLE[source.country]}/shop/product/${model.sku}` : model.url;
    return { price: model.price, currency: model.currency, inStock: null, url, code: model.sku };
  },

  async apple(source, requiredTitle) {
    const { text, finalUrl } = await getPage(`https://${APPLE[source.country]}/shop/${source.page ? encodeURI(source.page) : `product/${source.sku}`}`);
    const title = text.match(/<title[^>]*>([^<]*)/)?.[1] ?? "";
    const compact = title.replace(/\s/g, "");
    for (const word of [...(requiredTitle ?? []), ...(source.pageTitle ?? [])]) {
      if (!compact.includes(word)) throw new Error(`page title does not say ${word}: "${title}"`);
    }
    // One code can have several prices, like "+att" and "+unlocked". Carrier prices need a phone
    // plan, so only use the unlocked price, unless every price is the same.
    const matches = jsonLdProducts(text).flatMap((p) => [].concat(p.offers ?? []))
      .filter((o) => String(o.sku ?? "").split("+")[0] === source.sku);
    const offer = matches.find((o) => /\+unlocked$/i.test(o.sku)) ?? matches[0];
    if (offer && !/\+unlocked$/i.test(offer.sku) && new Set(matches.map((o) => Number(o.price))).size > 1) {
      throw new Error("several prices and none is marked unlocked");
    }
    if (offer) {
      return { price: offer.price, currency: offer.priceCurrency, inStock: stockFrom(offer.availability), url: finalUrl };
    }
    // Some countries sell a version only built to order. Apple's page is then for the same version (the
    // title check above confirms the memory and storage), but its one offer has a build code like "Z1LT+...".
    const built = jsonLdProducts(text).flatMap((p) => [].concat(p.offers ?? []));
    if (requiredTitle?.length && built.length === 1 && /^Z[0-9A-Z]{3}\+/.test(built[0].sku ?? "")) {
      return { price: built[0].price, currency: built[0].priceCurrency, inStock: null, url: finalUrl, code: null, custom: true };
    }
    // Apple China has no JSON-LD offer, but embeds the same part number and price.
    if (source.country === "cn" && new URL(finalUrl).host === "www.apple.com.cn") {
      // For iPhone and iPad the price is on the range page. The title check above already
      // confirmed the model, and the full part number must still match here.
      const pattern = new RegExp(`"partNumber":"${source.sku}","price":\\{"fullPrice":([0-9.]+)`);
      const range = finalUrl.match(/^https:\/\/www\.apple\.com\.cn\/shop\/buy-[a-z]+\/[a-z0-9-]+/)?.[0];
      const match = text.match(pattern) ?? (range ? (await getPage(range)).text.match(pattern) : null);
      if (match) return { price: match[1], currency: "CNY", inStock: null, url: finalUrl };
    }
    throw new Error("no price found for this exact model code");
  },

  async jsonld(source) {
    const { text, finalUrl } = await getPage(source.url, source.transport);
    const all = jsonLdProducts(text);
    const product = all.find((p) => (!source.sku || String(p.sku) === source.sku)
      && (!source.name || new RegExp(source.name, "i").test((p.name ?? "").replace(/\s+/g, " ").trim())));
    if (!product) throw new Error(`exact model not found. Page has: ${all.map((p) => p.name).slice(0, 3).join(" / ") || "nothing"}`);
    // Some shops put the wrong barcode on a page. If there is one, it must be ours.
    const barcodes = all.map((p) => p.gtin13 ?? p.gtin).filter(Boolean).map(String);
    if (source.barcode && barcodes.length > 0 && !barcodes.includes(source.barcode)) {
      throw new Error(`different barcode: ${barcodes[0]}`);
    }
    if (source.model && product.model && product.model !== source.model) {
      throw new Error(`wrong model number: ${product.model}`);
    }
    const offer = [].concat(product.offers ?? [])
      .filter((o) => o["@type"] !== "AggregateOffer")
      .filter((o) => !/Used|Refurbished|Damaged/i.test(o.itemCondition ?? ""))
      .map((o) => ({ ...[].concat(o.priceSpecification ?? [])[0], ...o }))
      .find((o) => o.price);
    if (!offer) throw new Error("no single price (a price range is not exact enough)");
    return { price: offer.price, currency: offer.priceCurrency, inStock: stockFrom(offer.availability), url: finalUrl };
  },

  // Croma's JSON-LD has an extra closing bracket, so it cannot be parsed. Only accept the one offer
  // whose link ends with our product code, on a page whose title and code also match.
  async croma(source) {
    const { text, finalUrl } = await getPage(source.url);
    const title = text.match(/<title[^>]*>([^<]*)/)?.[1] ?? "";
    if (!new RegExp(source.name, "i").test(title)) throw new Error(`wrong page title: "${title}"`);
    if (!new RegExp(`"sku":\\s*"${source.sku}"`).test(text)) throw new Error("product code does not match");
    const expectedModel = source.model ?? source.modelNumber;
    if (expectedModel) {
      // The page data writes "/" as /.
      const models = new Set([...text.matchAll(/"featureValues":\[\{"value":"([^"]*)"\}\],"name":"Model Number"/g)]
        .map((m) => JSON.parse(`"${m[1]}"`).trim()));
      if (models.size !== 1 || !models.has(expectedModel)) {
        throw new Error(`wrong model number: ${[...models].join(", ") || "none"}`);
      }
    }
    const offers = [...text.matchAll(/"offers":\s*(\{[^{}]*\})/g)].map((m) => {
      try { return JSON.parse(m[1]); } catch { return {}; }
    }).filter((o) => String(o.url ?? "").endsWith(`/p/${source.sku}`));
    if (offers.length !== 1) throw new Error(`expected 1 matching offer, found ${offers.length}`);
    return { price: offers[0].price, currency: offers[0].priceCurrency,
      inStock: stockFrom(offers[0].availability), url: finalUrl };
  },

  // iBox leaves the price out of its JSON-LD, so read the product data behind the visible price.
  async ibox(source) {
    const { text, finalUrl } = await getPage(source.url);
    const json = text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    if (!json) throw new Error("product data not found");
    const props = JSON.parse(json).props?.pageProps ?? {};
    const product = [props.productSimpleResult?.data, props.productConfigResult?.data]
      .find((p) => p?.sku === source.sku && new RegExp(source.name).test(p.name));
    if (!product) throw new Error("exact model not found");
    // The special price is what shoppers pay, unless iBox gives the discount as cashback later.
    const price = product.special_price > 0 && !product.special_price_as_cashback
      ? product.special_price : product.price;
    // iBox sells in rupiah only. A 0 here does not mean sold out: the MacBook pages said 0 while
    // the live page showed stock and an "add to cart" button, so treat it as unknown.
    return { price, currency: "IDR", inStock: product.stock_status === 1 ? true : null, url: finalUrl };
  },

  async shopify(source) {
    const url = `${source.base}/products/${source.handle}`;
    const { product } = JSON.parse((await getPage(`${url}.json`)).text);
    const variant = product.variants.find((v) =>
      [v.sku, v.barcode].some((code) => code && String(code).split("_")[0] === source.sku));
    if (!variant) throw new Error("no option has this exact code");
    if (!variant.price_currency) throw new Error("the shop does not state its currency");
    let inStock = null;
    try {
      const live = JSON.parse((await getPage(`${url}.js`)).text).variants.find((v) => v.id === variant.id);
      if (typeof live?.available === "boolean") inStock = live.available;
    } catch { /* stock stays unknown */ }
    return { price: variant.price, currency: variant.price_currency, inStock, url: `${url}?variant=${variant.id}` };
  },
};

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

function validManual(m) {
  return CURRENCY[m.country] && m.currency === CURRENCY[m.country] && m.price > 0 && m.store
    && /^https:\/\//.test(m.url ?? "") && !Number.isNaN(Date.parse(m.checkedAt));
}

const onlyIndex = process.argv.indexOf("--only");
const only = onlyIndex > 0 ? process.argv[onlyIndex + 1] : null;
const manual = await readJson(at("manual-prices.json"), []);
const old = await readJson(OUT, { products: [] });
const wanted = (p) => !only || p.id === only || p.family === only || (only === "dji" && p.brand === "DJI");
const onlyProduct = only ? [...old.products, ...listed].find(wanted) : null;
const wantedRange = (r) => !only || (onlyProduct.range ? r.path === onlyProduct.range
  : onlyProduct.brand === "Apple" && r.category === onlyProduct.category);
if (onlyIndex > 0 && !onlyProduct) throw new Error(`Unknown product: ${only}`);
const previous = new Map(old.products.flatMap((p) => p.offers.map((o) => [`${p.id}|${o.key}`, o])));

const fxResponse = await fetch("https://open.er-api.com/v6/latest/INR", { signal: AbortSignal.timeout(20000) });
const fx = await fxResponse.json();
if (fx.result !== "success") throw new Error("Exchange rates are unavailable. Nothing was changed.");
const rates = Object.fromEntries([...Object.values(CURRENCY), "USD"].map((code) => [code, fx.rates[code]]));
for (const [code, rate] of Object.entries(rates)) {
  if (!(rate > 0)) throw new Error(`Missing exchange rate for ${code}. Nothing was changed.`);
}

// Find every model in Apple's ranges. A model is added once, with one source for each country.
const products = listed.map((p) => ({ ...p, sources: [...p.sources] }));
const sameModel = (a, b) => a.brand === "Apple" && a.name === b.name && (a.option ?? "") === b.option;
for (const range of RANGES.filter(wantedRange)) {
  const models = new Map();
  const failed = [];
  for (const country of Object.keys(APPLE)) {
    try {
      for (const [key, model] of await readRange(country, range)) {
        if (!models.has(key)) models.set(key, { model, countries: [] });
        models.get(key).countries.push(country);
      }
    } catch (error) {
      failed.push(country);
      console.log(`RANGE ${range.path} | ${country} | ${error.cause?.code ?? error.message}`);
    }
  }
  for (const [key, { model, countries }] of models) {
    const sources = [...countries, ...failed].map((country) =>
      ({ type: "range", country, store: "Apple Store", official: true, range, key }));
    const known = products.find((p) => sameModel(p, model));
    if (known) known.sources.unshift(...sources);
    else {
      products.push({ id: slug(key), family: slug(model.name), brand: "Apple", category: range.category,
        name: model.name, option: model.option, spec: model.spec, range: range.path, sources });
    }
  }
}
// Find every DJI combo, by barcode. Malaysia and Thailand also give the English names.
if (!only || onlyProduct.brand === "DJI") {
  const attempt = async (label, read) => {
    try { return await read(); } catch (error) {
      console.log(`DJI   ${label} | ${error.cause?.code ?? error.message}`);
      return null; // null = couldn't be read. An empty Map = not sold there.
    }
  };
  const shops = {};
  for (const country of Object.keys(DJI_SHOPS)) shops[country] = await attempt(country, () => readDjiShop(country));
  for (const { handle, name, category } of DJI_FAMILIES) {
    if (only && only !== "dji" && onlyProduct.family !== slug(name)) continue;
    const found = new Map(); // barcode -> option
    for (const combos of Object.values(shops)) {
      for (const [ean, combo] of combos ?? []) {
        if (combo.handle === handle && !found.has(ean)) found.set(ean, comboName(name, combo.title));
      }
    }
    for (const extra of DJI_EXTRAS) if (extra.handle === handle) found.set(extra.ean, extra.option);
    const stores = {};
    for (const country of ["jp", "cn"]) {
      stores[country] = await attempt(`${country} ${handle}`, () => readDjiStore(country, handle));
    }
    for (const [ean, option] of found) {
      const sources = Object.entries({ jp: stores.jp, cn: stores.cn, ...shops })
        .filter(([, combos]) => !combos || combos.has(ean) || combos.has(DJI_ALIASES[ean]))
        .map(([country]) => ({ type: "dji", country, store: DJI_SHOPS[country]?.store ?? "DJI Store", official: true, handle, ean }));
      const known = products.find((p) => p.barcode === ean);
      if (known) known.sources.unshift(...sources);
      else {
        // Keep the name and id from last time, even if the shop that gave the name can't be read.
        const before = old.products.find((p) => p.barcode === ean);
        const label = before?.option ?? option;
        products.push({ id: before?.id ?? slug(`${name} ${label}`), family: slug(name), brand: "DJI", category,
          name, option: label, spec: label, barcode: ean, range: `dji:${handle}`, sources });
      }
    }
  }
}
// Look up every product in the shops that publish a full product list.
// They are different sites, so read them at the same time. Each one still gets its own delay.
await Promise.allSettled(SHOP_FEEDS.map(readFeed));
for (const shop of SHOP_FEEDS) {
  let items = null;
  try { ({ items } = await readFeed(shop)); } catch (error) {
    console.log(`FEED  ${shop.store} | ${error.cause?.code ?? error.message}`);
  }
  for (const product of products.filter(wanted)) {
    const codes = !shop.djiNames ? await codesFor(product, shop.country)
      : product.brand === "DJI" ? [djiKey(product.name, product.option)] : [];
    // If the list couldn't be read, or Apple's codes couldn't, try the products it had last time.
    // The last price is then kept with its original date.
    const had = previous.has(`${product.id}|${shop.country}:${shop.store}`);
    if (items && codes.length ? pickItem(items, codes) : had) {
      product.sources.push({ type: "feed", country: shop.country, store: shop.store, official: false, shop, codes });
    }
  }
}
for (const product of products.filter((p) => p.brand === "DJI" && wanted(p))) {
  const key = djiKey(product.name, product.option).toLowerCase();
  let combos = null;
  try { combos = await readBigCamera(product.name); } catch { /* logged below, if it had a price before */ }
  if (combos ? combos.has(key) : previous.has(`${product.id}|th:BIG Camera`)) {
    product.sources.push({ type: "bigcamera", country: "th", store: "BIG Camera", official: false, name: product.name, key });
  }
}
// If a whole range couldn't be read, keep its models. Their old prices drop out after KEEP_DAYS.
const recent = (offer) => Date.now() - Date.parse(offer.checkedAt) < KEEP_DAYS * 86400e3;
for (const p of old.products) {
  if (p.range && !products.some((x) => x.id === p.id) && p.offers.some(recent)) products.push({ ...p, sources: [] });
}

const output = [];
let updated = 0;
let skipped = 0;
for (const { sources, title, offers: _, ...product } of products) {
  if (!wanted(product)) {
    const kept = old.products.find((p) => p.id === product.id);
    if (kept) output.push({ ...product, offers: kept.offers });
    continue;
  }
  const offers = [];
  for (const source of sources) {
    const key = `${source.country}:${source.store}`;
    const before = previous.get(`${product.id}|${key}`);
    try {
      const result = await readers[source.type](source, title);
      const price = Number(result.price);
      const expected = CURRENCY[source.country];
      if (!(price > 0)) throw new Error(`bad price: ${result.price}`);
      if (result.currency !== expected) throw new Error(`wrong currency: ${result.currency}, expected ${expected}`);
      if (before && Math.abs(price / before.price - 1) > MAX_CHANGE) {
        throw new Error(`price jumped from ${before.price} to ${price}; check it by hand`);
      }
      offers.push({
        key, country: source.country, store: source.store, official: source.official,
        code: result.custom ? null : result.code ?? source.model ?? (["apple", "shopify"].includes(source.type) ? source.sku : null),
        price, currency: result.currency, inStock: result.inStock, url: result.url, ...(result.custom && { custom: true }),
        checkedAt: new Date().toISOString(),
      });
      updated += 1;
      console.log(`OK    ${product.id} | ${key} | ${price} ${result.currency} | stock: ${result.inStock}`);
    } catch (error) {
      skipped += 1;
      console.log(`SKIP  ${product.id} | ${key} | ${error.cause?.code ?? error.message}`);
      if (before) offers.push(before); // keeps its old date, so the site marks it as old
    }
  }
  // Official pages can be missing for a while, so keep a recent price with its original date.
  for (const o of old.products.find((p) => p.id === product.id)?.offers ?? []) {
    if (/^(Apple|DJI) Store/.test(o.store) && recent(o) && !offers.some((x) => x.key === o.key)) offers.push(o);
  }
  for (const m of manual.filter((entry) => entry.product === product.id)) {
    if (!validManual(m)) {
      skipped += 1;
      console.log(`SKIP  invalid manual price: ${JSON.stringify(m)}`);
      continue;
    }
    offers.push({
      key: `manual:${m.country}:${m.store}`, country: m.country, store: m.store, official: false, code: null,
      price: m.price, currency: m.currency, inStock: m.inStock ?? null, url: m.url,
      checkedAt: m.checkedAt, manual: true,
    });
  }
  // This runs last, so it also removes a wrong price that was saved earlier.
  for (const odd of oddPrices(offers, rates)) {
    console.log(`ODD   ${product.id} | ${odd.key} | ${odd.price} ${odd.currency} is far from the other shops, so it was left out`);
    offers.splice(offers.indexOf(odd), 1);
  }
  // A model found only on pages that failed the generation check has no prices, so leave it out.
  if (offers.length > 0 || !product.range) output.push({ ...product, offers });
}

if (updated === 0) throw new Error("No prices could be read. The existing data was not changed.");
// Group the list by type. Inside a family, show the cheapest option first.
const ORDER = ["phone", "tablet", "laptop", "desktop", "watch", "earbuds", "home", "headset", "display"];
const DJI_ORDER = ["drone", "camera", "audio"];
const position = (p) => (p.brand === "Apple" ? ORDER.indexOf(p.category) : ORDER.length + DJI_ORDER.indexOf(p.category));
const families = [...new Set(output.map((p) => p.family ?? p.id))];
const lowest = (p) => Math.min(...p.offers.map((o) => o.price / rates[o.currency]));
const usPrice = (p) => {
  const offer = p.offers.find((o) => o.key === "us:Apple Store");
  return offer ? offer.price / rates.USD : lowest(p);
};
output.sort((a, b) => position(a) - position(b)
  || families.indexOf(a.family ?? a.id) - families.indexOf(b.family ?? b.id) || usPrice(a) - usPrice(b));
const choices = familyChoices(output);
for (const product of output) product.choices = choices.get(product.id);
const data = { generatedAt: new Date().toISOString(), ratesUpdated: fx.time_last_update_utc, rates, products: output };
await mkdir(dirname(OUT), { recursive: true });
await writeFile(`${OUT}.tmp`, `${JSON.stringify(data, null, 1)}\n`);
await rename(`${OUT}.tmp`, OUT);
console.log(`\nUpdated ${updated} prices, skipped ${skipped}.`);
