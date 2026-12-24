import { HOMES, cheapest, convert, guessHome, homeSaving, isComparable, isFresh, isRestricted, pickVersion } from "./calc.js";

const COUNTRIES = {
  in: "India", jp: "Japan", cn: "China", my: "Malaysia", ae: "Dubai (UAE)",
  th: "Thailand", vn: "Vietnam", id: "Indonesia", us: "United States",
};
const ABROAD = ["jp", "cn", "my", "ae", "th", "vn", "id"];
// How each home country reads inside a sentence, and at the start of one.
const PLACE = { in: ["India", "India"], us: ["the US", "The US"] };
// Shops whose prices we can't read, so visitors can check them. A function gets the search words.
// Shopee asks for a login, so its prices can't be collected. Visitors can type in the price they see.
const SHOPEE = { th: ["shopee.co.th", "THB"], my: ["shopee.com.my", "MYR"], vn: ["shopee.vn", "VND"], id: ["shopee.co.id", "IDR"] };
const lazada = (domain) => ["Lazada", (words) => `https://www.lazada.${domain}/catalog/?q=${words}`];
const CHECK_YOURSELF = {
  th: { Apple: [["BaNANA", "https://www.bnn.in.th/en/p/apple/apple"], ["Studio7", "https://www.studio7thailand.com"],
    lazada("co.th")],
  DJI: [["BaNANA", "https://www.bnn.in.th/en"], lazada("co.th")] },
  my: { Apple: [["DirectD", "https://directd.com.my"], ["Senheng", "https://www.senheng.com.my"],
    ["Harvey Norman", "https://www.harveynorman.com.my"], lazada("com.my")],
  DJI: [["All IT Hypermarket", "https://www.allithypermarket.com.my"],
    lazada("com.my")] },
  id: { Apple: [["iBox", "https://ibox.co.id"], ["Digimap", "https://www.digimap.co.id"], lazada("co.id")],
    DJI: [["Eraspace", "https://eraspace.com"], lazada("co.id")] },
  vn: { Apple: [lazada("vn")], DJI: [lazada("vn")] },
};

// The product filters. Apple products are grouped by type.
const apple = (...categories) => (p) => p.brand === "Apple" && categories.includes(p.category);
const GROUPS = {
  All: () => true,
  iPhone: apple("phone"),
  iPad: apple("tablet"),
  Mac: apple("laptop", "desktop"),
  Watch: apple("watch"),
  AirPods: apple("earbuds"),
  "TV and Home": apple("home"),
  "Vision Pro": apple("headset"),
  Displays: apple("display"),
  "DJI drones": (p) => p.brand === "DJI" && p.category === "drone",
  "DJI cameras": (p) => p.brand === "DJI" && p.category === "camera",
  "DJI audio": (p) => p.brand === "DJI" && p.category === "audio",
};
const $ = (id) => document.getElementById(id);

// Builds elements with text only, so shop data can never become HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

function link(text, url) {
  if (!/^https:\/\//.test(url)) return el("span", {}, text);
  return el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text);
}

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`carryhome:${key}`)) ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(`carryhome:${key}`, JSON.stringify(value)); } catch { /* private window */ }
}

// Uses the browser's time zone and language only. No location request and no IP lookup.
function firstHome() {
  const saved = load("home", null);
  if (saved === "none" || (typeof saved === "string" && Object.hasOwn(HOMES, saved))) return saved;
  const oldIndiaSetting = load("india", null); // saved by the earlier version of this site
  if (typeof oldIndiaSetting === "boolean") return oldIndiaSetting ? "in" : "none";
  return guessHome(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language);
}

const usualCurrency = (home) => HOMES[home]?.currency ?? "USD";
const startHome = firstHome();
const state = {
  data: null,
  productId: new URLSearchParams(location.search).get("product"),
  group: "All",
  query: "",
  currency: load("currency", usualCurrency(startHome)),
  home: startHome, // "in", "us" or "none"
  countries: new Set([...ABROAD, "in"]),
  cardFee: "", dutyRate: "", otherCosts: "", salesTax: "",
  costsOpen: false,
  shopee: load("shopee", {}), // "product|country" -> { price, at }, kept in this browser only
};

function money(amount, currency) {
  const locale = currency === "INR" ? "en-IN" : "en";
  const digits = ["JPY", "VND", "IDR", "INR"].includes(currency) ? 0 : 2;
  // Show $1,299 for whole amounts, and $88.60 rather than $88.6.
  const whole = Number.isInteger(Number(amount.toFixed(digits)));
  return new Intl.NumberFormat(locale, {
    style: "currency", currency, minimumFractionDigits: whole ? 0 : digits, maximumFractionDigits: digits,
  }).format(amount);
}
// US buyers can compare Indian prices too. For buyers in India, India is the home price.
const abroad = () => (state.home === "us" ? ["in", ...ABROAD] : ABROAD);
const hasHome = () => state.home !== "none";
const familyOf = (product) => product.family ?? product.id;
const sizesOf = (product) => state.data.products.filter((p) => familyOf(p) === familyOf(product));

const shown = (inr) => money(convert(inr, "INR", state.currency, state.data.rates), state.currency);

const searchWords = (product) =>
  encodeURIComponent(`${product.name} ${product.option ?? ""}`.replace(/[/,()]/g, " ").replace(/\s+/g, " ").trim());
const shopeeUrl = (product, country) => `https://${SHOPEE[country][0]}/search?keyword=${searchWords(product)}`;

// The shop prices, plus any Shopee price this visitor typed in. Like the others, it expires after 72 hours.
function offersOf(product) {
  const typed = Object.keys(SHOPEE).flatMap((country) => {
    const saved = state.shopee[`${product.id}|${country}`];
    if (!(saved?.price > 0) || Number.isNaN(Date.parse(saved.at))) return [];
    return [{ country, store: "Shopee", official: false, code: null, price: saved.price, currency: SHOPEE[country][1],
      inStock: null, url: shopeeUrl(product, country), checkedAt: saved.at, typed: true }];
  });
  return [...product.offers, ...typed];
}

function shopeeRow(product, country) {
  const key = `${product.id}|${country}`;
  const [, currency] = SHOPEE[country];
  const id = `shopee-${country}`;
  return el("div", { class: "shopee" },
    el("div", {}, link("Find it on Shopee", shopeeUrl(product, country)),
      el("div", { class: "meta" }, "Shopee needs a login, so type in the price you see. Check that it's new and the same version.")),
    el("label", {}, `Shopee price (${currency})`, el("input", {
      type: "number", min: "0", step: "any", inputMode: "decimal", id, value: state.shopee[key]?.price ?? "", placeholder: "Add price",
      onchange: (event) => {
        const price = numberFrom(event.target.value, 0);
        if (price > 0) state.shopee[key] = { price, at: new Date().toISOString() };
        else delete state.shopee[key];
        save("shopee", state.shopee);
        renderDetail();
        $(id)?.focus({ preventScroll: true });
      },
    })));
}

function when(iso) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    .format(new Date(iso));
}

// Empty or invalid input becomes the fallback, so a typo never changes the maths silently.
function numberFrom(text, fallback, max = Infinity) {
  if (String(text).trim() === "") return fallback;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= max ? value : fallback;
}

// Simple drawings made for this site, not product photos.
const DEVICES = {
  laptop: "M13 8h38v26H13zM5 38h54l-3 4H8z",
  phone: "M22 4h20a3 3 0 0 1 3 3v34a3 3 0 0 1-3 3H22a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM28 9h8",
  tablet: "M13 6h38a3 3 0 0 1 3 3v30a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM49 22v4",
  camera: "M12 11h40v27H12zM40 25a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM45 17h2",
  audio: "M25 8a7 7 0 0 1 14 0v14a7 7 0 0 1-14 0zM18 21c0 10 6 15 14 15s14-5 14-15M32 36v8M25 44h14",
  desktop: "M8 6h48v28H8zM32 34v8M22 42h20",
  display: "M6 5h52v31H6zM26 36v7M38 36v7M20 43h24",
  watch: "M23 13h18a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H23a4 4 0 0 1-4-4V17a4 4 0 0 1 4-4zM24 13l2-9h12l2 9M24 35l2 9h12l2-9M45 21v5",
  earbuds: "M26 25V11a8 8 0 1 0-11 7v22h5V25zM38 25V11a8 8 0 1 1 11 7v22h-5V25z",
  home: "M20 12c0-4 24-4 24 0v22c0 8-24 8-24 0zM20 12c0 4 24 4 24 0",
  headset: "M8 16c12-6 36-6 48 0v14c-4 7-15 6-19-1-3-4-7-4-10 0-4 7-15 8-19 1z",
  drone: "M22 19h20v11H22zM22 20 10 13M42 20l12-7M22 29l-12 7M42 29l12 7M4 13h12M48 13h12M4 36h12M48 36h12",
};

function deviceIcon(category) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "device");
  svg.setAttribute("viewBox", "0 0 64 48");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", DEVICES[category] ?? "");
  svg.append(path);
  return svg;
}

function renderBrands() {
  // Leave out a filter when no product matches it.
  const groups = Object.keys(GROUPS).filter((group) => state.data.products.some(GROUPS[group]));
  $("brands").replaceChildren(...groups.map((group) => el("button", {
    class: "tab", type: "button", id: `group-${group}`, "aria-pressed": String(state.group === group),
    onclick: () => {
      state.group = group;
      renderBrands();
      renderProducts();
      $("products").scrollLeft = 0;
      $(`group-${group}`).focus();
    },
  }, group)));
}

function selectProduct(id) {
  state.productId = id;
  const url = new URL(location.href);
  url.searchParams.set("product", id);
  url.hash = "";
  history.replaceState(null, "", url);
  renderProducts();
  renderDetail();
}

// One card for each product. Its sizes are chosen at the top of the page.
function renderProducts() {
  const words = state.query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = new Map();
  for (const p of state.data.products) {
    const text = `${p.brand} ${p.name} ${p.spec}`.toLowerCase();
    const matches = GROUPS[state.group](p) && words.every((w) => text.includes(w));
    if (matches && !found.has(familyOf(p))) found.set(familyOf(p), p);
  }
  const current = state.data.products.find((p) => p.id === state.productId);
  $("products").replaceChildren(...(found.size ? [...found].map(([family, p]) => {
    const sizes = sizesOf(p);
    const options = sizes.map((size) => size.option).join(", ");
    return el("button", {
      class: "product", type: "button", id: `product-${family}`, "aria-pressed": String(family === familyOf(current)),
      onclick: () => {
        selectProduct(p.id);
        $(`product-${family}`)?.focus({ preventScroll: true });
        $("overview").scrollIntoView({ block: "start" });
      },
    }, deviceIcon(p.category), el("strong", {}, p.name),
    el("span", {}, sizes.length === 1 ? p.spec : options.length > 48 ? `${sizes.length} versions` : options));
  }) : [el("p", { class: "empty" }, "No products match your search.")]));
}

function optionLabel(product) {
  const keys = Object.keys(product.choices ?? {});
  return keys.length === 1 ? keys[0] : "Version";
}

// One labeled row for each thing that can be chosen, like Storage or Connection.
function choicePicker(product) {
  const sizes = sizesOf(product);
  const keys = Object.keys(product.choices ?? {});
  const rows = keys.map((key) => [key, [...new Set(sizes.map((size) => size.choices?.[key]).filter(Boolean))]])
    .filter(([, values]) => values.length > 1);
  if (!rows.length) return product.option ? el("p", { class: "one-version" }, `Only one version here: ${product.option}`) : null;
  const others = (size, key) => keys.every((k) => k === key || size.choices[k] === product.choices[k]);
  return el("div", { class: "choices" }, el("p", { class: "choose" }, "Choose your version"),
    ...rows.map(([key, values]) => {
      const order = (v) => (/^\d+TB$/.test(v) ? parseInt(v, 10) * 1024 : parseInt(v, 10));
      if (values.every((v) => /^\d+(GB|TB)$/.test(v))) values.sort((a, b) => order(a) - order(b));
      return el("div", { class: "choice", role: "group", "aria-label": key },
        el("span", { class: "choice-name" }, key),
        el("div", { class: "choice-values" }, ...values.map((value) => {
          const exact = sizes.some((size) => size.choices[key] === value && others(size, key));
          const id = `choice-${key}-${value}`;
          return el("button", {
            class: `size${exact ? "" : " changes"}`, type: "button", id, "aria-pressed": String(product.choices[key] === value),
            title: exact ? "" : "Choosing this also changes another choice",
            onclick: () => { selectProduct(pickVersion(sizes, product, key, value).id); $(id)?.focus({ preventScroll: true }); },
          }, value);
        })));
    }));
}

// Stays on screen, so visitors can change the version while they look at the shop prices.
function barPicker(product) {
  const sizes = sizesOf(product);
  if (sizes.length < 2) return el("strong", {}, product.option ? `${product.name}, ${product.option}` : product.name);
  return el("label", { class: "bar-picker" }, el("strong", {}, product.name), el("select", {
    id: "bar-version", "aria-label": `Choose the ${product.name} version`,
    onchange: (event) => { selectProduct(event.target.value); $("bar-version")?.focus({ preventScroll: true }); },
  }, ...sizes.map((size) => el("option", { value: size.id, selected: size.id === product.id }, size.option))));
}

// Says what a saving leaves out, like " before customs duty and US sales tax".
function caveat({ dutyUnknown, taxUnknown }) {
  const missing = [dutyUnknown && "customs duty", taxUnknown && "US sales tax"].filter(Boolean);
  return missing.length ? ` before ${missing.join(" and ")}` : "";
}

function savingLine(result) {
  if (result.status === "no-price") return el("p", { class: "saving" }, `No current price in ${PLACE[state.home][0]} to compare`);
  if (result.status !== "ok") return null;
  const suffix = caveat(result);
  return result.saving >= 0
    ? el("p", { class: "saving up" }, `Save ${shown(result.saving)}${suffix}`)
    : el("p", { class: "saving down" }, `Costs ${shown(-result.saving)} more than ${PLACE[state.home][0]}${suffix}`);
}

function priceRail(inr, highest) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "rail");
  svg.setAttribute("viewBox", "0 0 100 6");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const [name, width] of [["track", 100], ["fill", (inr / highest) * 100]]) {
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("class", name);
    rect.setAttribute("width", String(width));
    rect.setAttribute("height", "6");
    svg.append(rect);
  }
  return svg;
}

function offerRow(offer) {
  const inr = convert(offer.price, offer.currency, "INR", state.data.rates);
  const stock = offer.inStock === true ? "In stock online" : offer.inStock === false ? "Out of stock" : "Stock not confirmed";
  const notes = [
    offer.typed ? "Price you entered" : offer.official ? "Official store" : "Retailer", !offer.typed && stock,
    `${offer.typed ? "Added" : "Checked"} ${when(offer.checkedAt)}`,
    offer.custom && "Built to order", offer.code && `Code ${offer.code}`, offer.manual && "Entered by hand",
    !isFresh(offer) && "Old price, not used in the comparison",
  ].filter(Boolean);
  return el("li", { class: `offer${isComparable(offer) ? "" : " off"}` },
    el("div", {}, link(offer.store, offer.url), el("div", { class: "meta" }, notes.join(", "))),
    el("div", { class: "money" }, shown(inr),
      state.currency !== offer.currency && el("span", { class: "meta" }, money(offer.price, offer.currency))));
}

function countryCard(product, row, context) {
  const { country, offers, best, result } = row;
  const isBest = country === context.bestCountry;
  const sorted = [...offers].sort((a, b) => Number(isComparable(b)) - Number(isComparable(a)) || a.price - b.price);
  const words = searchWords(product);
  const links = (CHECK_YOURSELF[country]?.[product.brand] ?? [])
    .map(([name, url]) => link(name, typeof url === "function" ? url(words) : url));
  return el("article", { class: `country${isBest ? " best" : ""}` },
    el("div", { class: "country-head" },
      el("h3", {}, COUNTRIES[country], isBest && el("span", { class: "tag" }, "Lowest price abroad")),
      el("div", { class: "price" }, best ? shown(best.inr) : "Not available"),
      result && best && savingLine(result)),
    sorted.length > 0 && el("ul", { class: "offers" }, ...sorted.map(offerRow)),
    !best && el("p", { class: "empty" }, offers.length ? "No current in-stock price." : "No price we could verify."),
    SHOPEE[country] && shopeeRow(product, country),
    links.length > 0 && el("p", { class: "also" }, "Not compared here, check yourself: ",
      ...links.flatMap((shop, i) => (i ? [", ", shop] : [shop]))));
}

function customsNotice(product) {
  if (state.home === "us") return usNotice(product);
  const allowance = money(HOMES.in.allowance, "INR");
  const source = link("Read the rules", "https://www.indiabudget.gov.in/doc/cen/cus1426.pdf");
  if (product.category === "drone") {
    return el("div", { class: "notice" },
      el("strong", {}, "Don't buy this abroad to bring to India. "),
      "India prohibits importing fully built foreign drones, with limited exceptions. Customs may stop it, so no saving is shown. ",
      link("About the ban", "https://www.nishithdesai.com/default.aspx?id=5320"));
  }
  if (product.category === "laptop") {
    return el("div", { class: "notice" },
      "Passengers aged 18 or over (not crew) can bring one new laptop in their own baggage duty-free. This doesn't cover couriered laptops or a second laptop. Keep the invoice. ", source);
  }
  return el("div", { class: "notice" },
    `This usually counts towards your total duty-free allowance, along with your other purchases. It's ${allowance} for Indian residents and tourists of Indian origin arriving by air or sea. Land arrivals and other foreign tourists have different limits. You may pay duty above your limit, and the rate must be checked with Indian customs. `,
    product.category === "tablet" && "Ask customs how they treat tablets. ",
    product.category === "desktop" && "Ask customs how they treat desktop computers before buying. ",
    product.category === "display" && "Ask customs how they treat displays before buying. The allowance may not cover them. ", source);
}

function usNotice(product) {
  if (isRestricted("us", product)) {
    return el("div", { class: "notice" },
      el("strong", {}, "Check the US import rules before buying this abroad. "),
      "New foreign-made drones without FCC approval can't be imported or sold in the US, and some reports say other new DJI products are affected too. We haven't confirmed the rules for this model, so no US saving is shown. ",
      link("FCC questions and answers", "https://www.fcc.gov/covered-list-faqs-uas-and-uas-critical-components"));
  }
  return el("div", { class: "notice" },
    `Returning US residents can often bring back up to ${money(HOMES.us.allowance, "USD")} of goods in total duty-free. You must have the goods with you, declare them, and buy them for yourself or as gifts. You usually need to have been abroad for at least 48 hours and not used the allowance in the past 30 days. Some trips have a $200 or $1,600 limit, and other visitors have different rules. You may pay duty above your limit, so check the rate with US Customs. `,
    link("Read the rules", "https://www.cbp.gov/travel/us-citizens/know-before-you-go/what-expect-when-you-return"));
}

function costFields() {
  const us = state.home === "us";
  const field = (key, label, attrs) => el("label", {}, label, el("input", {
    type: "number", min: "0", step: "any", inputMode: "decimal", id: `cost-${key}`, value: state[key], ...attrs,
    onchange: (event) => { state[key] = event.target.value; renderDetail(); $(`cost-${key}`)?.focus(); },
  }));
  return el("details", { class: "costs", open: state.costsOpen, ontoggle: (e) => { state.costsOpen = e.target.open; } },
    el("summary", {}, us ? "Add sales tax, card fee, customs duty and other costs" : "Add card fee, customs duty and other costs"),
    el("div", { class: "cost-fields" },
      us && field("salesTax", "Your US sales tax (%)", { max: "30", placeholder: "Not included" }),
      field("cardFee", "Card fee (%)", { max: "100", placeholder: "0" }),
      field("dutyRate", "Customs duty rate (%)", { max: "200", placeholder: "Not included" }),
      field("otherCosts", us ? "Other costs ($)" : "Other costs (₹)", { placeholder: "0" })),
    el("p", { class: "muted" }, us
      ? "Sales tax is added to the US price. If you don't pay any, enter 0. Duty is worked out only on this item's price above $800. If you're bringing other goods or have a different limit, the duty could be higher."
      : "Duty is worked out only on this item's price above ₹75,000, and not for a laptop. If you're bringing other goods or have a different limit, the duty could be higher."));
}

// Returns the main message for the top of the page: [text, details, is it a saving?].
function headline(product, { homeBest, bestRow }) {
  if (!bestRow) {
    return ["No current prices abroad", "Choose more countries or check again after the next update."];
  }
  if (isRestricted(state.home, product)) {
    return state.home === "us"
      ? ["Check US import rules first", "We haven't confirmed whether you can bring this DJI product into the US, so no saving is shown."]
      : ["Don't buy this abroad to bring to India",
        "India prohibits importing fully built foreign drones, with limited exceptions. No saving is shown."];
  }
  const place = `${COUNTRIES[bestRow.country]}, ${bestRow.best.offer.store}`;
  if (!hasHome()) return [`From ${shown(bestRow.best.inr)}`, `Lowest price abroad: ${place}`];
  const { result } = bestRow;
  const [inside, start] = PLACE[state.home];
  if (!homeBest || result.status !== "ok") {
    return [`From ${shown(bestRow.best.inr)}`,
      `Lowest price abroad: ${place}. There's no current price in ${inside}, so we can't show a saving.`];
  }
  const before = caveat(result);
  const added = result.total > bestRow.best.inr ? " including the costs you added" : "";
  const taxed = result.homeTotal > homeBest.inr ? " including sales tax" : "";
  const summary = `${place}: ${shown(result.total)}${added}. ${start}, ${homeBest.offer.store}: ${shown(result.homeTotal)}${taxed}.`;
  if (result.saving <= 0) return [`${start} is cheaper${before}`, summary];
  const note = state.home === "in" ? " India bank offers aren't included."
    : " We only check Apple's US store, so another US shop may be cheaper, especially during a sale.";
  return [`Save up to ${shown(result.saving)}${before}`, `${summary} Travel isn't included unless you add it.${note}`, true];
}

function shopButton(offer, text, size = "") {
  const button = link(text, offer.url);
  button.className = `btn main ${size}`.trim();
  return button;
}

function renderTop(product, comparison, restricted) {
  const { homeBest, bestRow } = comparison;
  const [lead, details, good] = headline(product, comparison);
  // Link to the home country's cheapest shop when it wins. Never promote a shop for a restricted product.
  const homeWins = bestRow?.result?.status === "ok" && bestRow.result.saving <= 0;
  const offer = restricted ? null : homeWins ? homeBest.offer : bestRow?.best.offer;
  $("hero").replaceChildren(
    el("p", { class: "spec" }, `${product.brand}, ${product.spec}`),
    el("h1", {}, product.name),
    choicePicker(product),
    el("p", { class: `lead${good ? " good" : ""}` }, lead),
    el("p", {}, details),
    el("div", { class: "actions" },
      offer && shopButton(offer, `View at ${offer.store}`),
      el("a", { class: "btn", href: "#compare" }, "Compare countries")));
  $("product-bar").replaceChildren(
    barPicker(product),
    el("a", { href: "#picker" }, "Products"),
    el("a", { href: "#prices" }, "At a glance"),
    el("a", { href: "#compare" }, "Countries"),
    offer ? shopButton(offer, "View best price", "small")
      : el("a", { class: "btn small", href: "#compare" }, "See prices"));
}

function statTile(title, figure, note, kind = "") {
  return el("div", { class: `tile stat ${kind}`.trim() },
    el("h3", {}, title), el("p", { class: "figure" }, figure), el("p", { class: "muted" }, note));
}

// `restricted` hides the "lowest price" tile, so the page never recommends a restricted import.
function glance({ rows, homeBest, bestRow }, highest, restricted) {
  const priced = rows.filter((r) => r.best);
  const bars = priced.map((r) => ({
    name: COUNTRIES[r.country], inr: r.best.inr, kind: !restricted && r === bestRow ? "best" : "",
  }));
  if (hasHome() && homeBest) bars.push({ name: COUNTRIES[state.home], inr: homeBest.inr, kind: "home" });
  bars.sort((a, b) => a.inr - b.inr);
  const gap = priced.length > 1 ? priced.at(-1).best.inr - priced[0].best.inr : null;
  const secondTile = () => (hasHome()
    ? statTile(`Lowest price in ${PLACE[state.home][0]}`, homeBest ? shown(homeBest.inr) : "Not available",
      homeBest ? `${homeBest.offer.store}${state.home === "us" ? ", before sales tax" : ""}` : "No current price we could verify")
    : statTile("Difference between countries", gap === null ? "Not available" : shown(gap),
      gap === null ? "Choose at least two countries with prices" : "Between the cheapest and most expensive country"));
  const showStats = !restricted && Boolean(bestRow);
  return el("div", { class: "tiles" },
    showStats && statTile("Lowest price abroad", shown(bestRow.best.inr),
      `${COUNTRIES[bestRow.country]}, ${bestRow.best.offer.store}`, "abroad"),
    showStats && secondTile(),
    el("div", { class: `tile chart${showStats ? "" : " full"}` },
      el("h3", {}, "Lowest price in each country"),
      el("p", { class: "muted" }, state.home === "us" ? "Before card fees, duty, US sales tax and other costs" : "Before card fees, duty and other costs"),
      bars.length
        ? el("ul", { class: "bars" }, ...bars.map((bar) => el("li", { class: bar.kind },
          el("span", {}, bar.name), el("strong", {}, shown(bar.inr)), priceRail(bar.inr, highest))))
        : el("p", {}, "No current prices.")));
}

function bandHead(title, text) {
  return el("div", { class: "band-head" }, el("h2", {}, title), el("p", {}, text));
}

function compare(product) {
  const { rates } = state.data;
  const all = offersOf(product);
  const homeOffers = all.filter((o) => o.country === state.home);
  const homeBest = cheapest(homeOffers, rates);
  const costs = {
    cardFee: numberFrom(state.cardFee, 0, 100),
    dutyRate: numberFrom(state.dutyRate, null, 200),
    otherCosts: numberFrom(state.otherCosts, 0),
    salesTax: numberFrom(state.salesTax, null, 30),
  };
  const rows = abroad().filter((c) => state.countries.has(c)).map((country) => {
    const offers = all.filter((o) => o.country === country);
    const best = cheapest(offers, rates);
    const result = hasHome()
      ? homeSaving({ home: state.home, brand: product.brand, category: product.category,
        foreignInr: best?.inr, homeInr: homeBest?.inr, rates, ...costs })
      : null;
    return { country, offers, best, result };
  }).sort((a, b) => (a.best?.inr ?? Infinity) - (b.best?.inr ?? Infinity));
  return { rows, homeOffers, homeBest, bestRow: rows.find((r) => r.best) };
}

function sizeTable(product) {
  const sizes = sizesOf(product);
  if (sizes.length < 2) return null;
  const cell = (text, className = "") => el("td", { class: className }, text);
  const row = (size) => {
    const { bestRow, homeBest } = compare(size);
    const result = bestRow?.result;
    const where = bestRow ? `${shown(bestRow.best.inr)}, ${COUNTRIES[bestRow.country]}` : "Not available";
    const saving = result?.status !== "ok" ? "Not available"
      : result.saving > 0 ? `${shown(result.saving)}${caveat(result)}`
        : `${PLACE[state.home][1]} is cheaper${caveat(result)}`;
    return el("tr", { class: size.id === product.id ? "current" : "" },
      el("th", { scope: "row" }, size.option), cell(where),
      hasHome() && cell(homeBest ? shown(homeBest.inr) : "Not available"),
      hasHome() && cell(saving, result?.saving > 0 ? "good" : ""));
  };
  return el("div", { class: "tile size-table" },
    el("h3", {}, "Compare versions"),
    el("div", { class: "table-scroll", tabIndex: 0, role: "region", "aria-label": "Compare versions" }, el("table", {},
      el("thead", {}, el("tr", {},
        el("th", { scope: "col" }, optionLabel(product)),
        el("th", { scope: "col" }, "Lowest price abroad"),
        hasHome() && el("th", { scope: "col" }, `Lowest price in ${PLACE[state.home][0]}`),
        hasHome() && el("th", { scope: "col" }, "Saving"))),
      el("tbody", {}, ...sizes.map(row)))));
}

function renderDetail() {
  const { products } = state.data;
  const product = products.find((p) => p.id === state.productId) ?? products[0];
  state.productId = product.id;
  document.title = `${product.name}${product.option ? ` ${product.option}` : ""} prices | CarryHome`;

  const comparison = compare(product);
  const { rows, homeOffers, homeBest, bestRow } = comparison;
  const highest = Math.max(1, ...rows.map((r) => r.best?.inr ?? 0), homeBest?.inr ?? 0);
  // Never recommend a country when the buyer may not be able to take the product home.
  const restricted = isRestricted(state.home, product);
  const context = { bestCountry: restricted ? null : bestRow?.country };
  const codes = new Set(product.offers.filter((o) => o.code).map((o) => o.code.slice(0, 5)));

  renderTop(product, comparison, restricted);
  $("detail").replaceChildren(
    el("section", { class: "band", id: "prices" },
      bandHead("The prices at a glance", `${product.name}, ${product.spec}`),
      glance(comparison, highest, restricted),
      sizeTable(product),
      el("div", { class: "notes" },
        hasHome() && customsNotice(product),
        product.category === "phone" && codes.size > 1 && el("div", { class: "notice" },
          "iPhone models differ by country. Check SIM and eSIM type, network support and warranty before buying. Compare the model codes below."),
        product.brand === "DJI" && product.category === "drone" && el("div", { class: "notice" },
          "Drones can differ by country, including radio settings, charger and warranty. Check the barcode, the local flying rules and that the drone works where you live."),
        ["watch", "home", "display", "desktop", "headset"].includes(product.category) && el("div", { class: "notice" },
          "Before buying, check the plug, voltage, warranty and which features work in your country. Cellular watches may not work with your mobile network."),
        hasHome() && !restricted && costFields())),
    el("section", { class: "band", id: "compare" },
      bandHead("Compare the shops", "Choose the countries to compare. Colors can vary by shop. Sold-out and old prices are never used as the lowest price."),
      el("div", { class: "tabs countries", role: "group", "aria-label": "Countries to compare" },
        ...abroad().map((country) => el("button", {
          class: "tab", type: "button", id: `country-${country}`, "aria-pressed": String(state.countries.has(country)),
          onclick: () => {
            if (!state.countries.delete(country)) state.countries.add(country);
            renderDetail();
            $(`country-${country}`).focus({ preventScroll: true });
          },
        }, COUNTRIES[country]))),
      el("div", { class: "country-grid" },
        ...rows.map((row) => countryCard(product, row, context)),
        hasHome() && countryCard(product, { country: state.home, offers: homeOffers, best: homeBest }, context))));
}

async function start() {
  try {
    const response = await fetch("data/prices.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
  } catch {
    $("hero").replaceChildren(el("p", {}, "Prices couldn't be loaded. Please refresh the page."));
    return;
  }
  const codes = Object.keys(state.data.rates);
  if (!codes.includes(state.currency)) state.currency = "INR";
  if (!state.data.products.some((p) => p.id === state.productId)) state.productId = state.data.products[0].id;

  const names = new Intl.DisplayNames(["en"], { type: "currency" });
  $("currency").replaceChildren(...codes.map((code) =>
    el("option", { value: code, selected: code === state.currency }, `${code}, ${names.of(code)}`)));
  $("currency").addEventListener("change", (event) => {
    state.currency = event.target.value;
    save("currency", state.currency);
    renderDetail();
  });
  $("home").value = state.home;
  $("home").addEventListener("change", (event) => {
    state.home = event.target.value;
    save("home", state.home);
    // Each home country uses its own currency and rules, so old costs no longer apply.
    Object.assign(state, { cardFee: "", dutyRate: "", otherCosts: "", salesTax: "" });
    if (load("currency", null) === null) {
      state.currency = usualCurrency(state.home);
      $("currency").value = state.currency;
    }
    renderDetail();
  });
  $("search").addEventListener("input", (event) => { state.query = event.target.value; renderProducts(); });
  $("updated").textContent = `Price check last run ${when(state.data.generatedAt)}. Each price shows its own check time. Exchange rates: ${state.data.ratesUpdated}.`;

  renderBrands();
  renderProducts();
  renderDetail();
  const chosen = $(`product-${familyOf(state.data.products.find((p) => p.id === state.productId))}`);
  $("products").scrollLeft = chosen.offsetLeft - 4;
}

start();
