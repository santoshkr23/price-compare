// Apple shows every model in a range on one page, so one request per country covers them all.
// Apple uses the same English model names in its page data for every country. That name, including
// the generation, is how the same model is matched. Macs are different: see find-macs.mjs.
export const RANGES = [
  { path: "buy-iphone/iphone-duo", kind: "list", category: "phone" },
  { path: "buy-iphone/iphone-18-pro", kind: "list", category: "phone" },
  { path: "buy-iphone/iphone-air", kind: "list", category: "phone" },
  { path: "buy-iphone/iphone-17", kind: "list", category: "phone" },
  { path: "buy-iphone/iphone-17e", kind: "list", category: "phone" },
  { path: "buy-iphone/iphone-16", kind: "list", category: "phone" },
  { path: "buy-ipad/ipad-pro", kind: "list", category: "tablet" },
  { path: "buy-ipad/ipad-air", kind: "list", category: "tablet" },
  { path: "buy-ipad/ipad", kind: "list", category: "tablet" },
  { path: "buy-ipad/ipad-mini", kind: "list", category: "tablet" },
  { path: "buy-watch/apple-watch", kind: "watch", category: "watch" },
  { path: "buy-watch/apple-watch-ultra", kind: "watch", category: "watch" },
  { path: "buy-watch/apple-watch-se", kind: "watch", category: "watch" },
  { path: "buy-airpods/airpods-pro-3", kind: "single", category: "earbuds" },
  { path: "buy-airpods/airpods-5/with-wireless-charging-case", kind: "single", category: "earbuds" },
  { path: "buy-airpods/airpods-5/without-wireless-charging-case", kind: "single", category: "earbuds" },
  { path: "buy-airpods/airpods-max-2", kind: "single", category: "earbuds" },
  { path: "buy-tv/apple-tv-4k", kind: "single", category: "home" },
  { path: "buy-homepod/homepod", kind: "list", category: "home" },
  { path: "buy-homepod/homepod-mini", kind: "list", category: "home" },
  { path: "buy-home/apple-homeview", kind: "list", category: "home" },
  { path: "buy-vision/apple-vision-pro", kind: "vision", category: "headset" },
  { path: "buy-mac/studio-display", kind: "list", category: "display" },
  { path: "buy-mac/studio-display-xdr", kind: "list", category: "display" },
];

export const slug = (text) => text.toLowerCase().replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const tidy = (text) => text.replace(/[‐‑]/g, "-").replace(/\s+/g, " ").trim();

// Splits a full name into the model and its color. Displays have no color in their names.
function splitColor(name, category) {
  if (category === "display") return [name, ""];
  const match = category === "phone"
    ? name.match(/^(iPhone .+? \d+(?:GB|TB)) (.+)$/)
    : name.match(/^(.+) - (.+)$/);
  return match ? [match[1], match[2]] : [name, ""];
}

// Reads the whole {...} that starts at `start`, ignoring brackets inside text.
export function objectAt(text, start) {
  let depth = 0;
  let inText = false;
  for (let i = start; i < text.length; i += 1) {
    const c = text[i];
    if (inText) {
      if (c === "\\") i += 1;
      else if (c === '"') inText = false;
    } else if (c === '"') inText = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(text.slice(start, i + 1));
    }
  }
  throw new Error("page data is cut off");
}

function pricesByKey(text, pattern) {
  const found = new Map();
  for (const match of text.matchAll(pattern)) {
    let amount;
    try { amount = Number(objectAt(text, match.index + match[0].length - 1).amount); } catch { continue; }
    if (amount > 0) found.set(match[1], [...(found.get(match[1]) ?? []), amount]);
  }
  return found;
}

function watchOption(key) {
  const parts = key.replace(/^watch_cases-/, "").split("-");
  const size = parts.find((p) => /^\d+mm$/.test(p));
  const signal = { gps: "GPS", gpscell: "GPS + Cellular" }[parts.find((p) => /^gps/.test(p))];
  const material = parts.find((p) => !/^\d+mm$|^gps/.test(p));
  return [[size, material].filter(Boolean).join(" "), signal].filter(Boolean).join(", ");
}

// Returns a Map: model key -> { name, option, spec, price, sku }, or { ..., error } when colors
// have different prices. Products is the page's JSON-LD product list.
export function parseRange({ kind, category }, text, products) {
  const groups = new Map();
  const add = (name, option, spec, price, sku, color = "") => {
    const key = option ? `${name} ${option}` : name;
    const group = groups.get(key) ?? { name, option, spec, items: [] };
    group.items.push({ price: Number(price), sku, color });
    groups.set(key, group);
  };

  if (kind === "list") {
    const pattern = /"partNumber":"([A-Z0-9]+\/A)","price":\{"fullPrice":([0-9.]+)\},"category":"[^"]+","name":("(?:[^"\\]|\\.)+")/g;
    for (const [, sku, price, json] of text.matchAll(pattern)) {
      const [model, color] = splitColor(tidy(JSON.parse(json)), category);
      let name = model;
      let option = "";
      if (category === "phone") [, name, option] = model.match(/^(.+) (\d+(?:GB|TB))$/) ?? [null, model, ""];
      if (category === "tablet") [, name, option] = model.match(/^(.*?iPad.*?) (Wi-Fi.*)$/) ?? [null, model, ""];
      if (category === "display") [, name, option] = model.match(/^(.+?) - (.+)$/) ?? [null, model, ""];
      option = option.replace(" with ", ", ").replace(/ - /g, ", ");
      const spec = category === "phone" ? `${option}, SIM-free` : option || "All colors";
      add(name, option, spec, price, sku, color);
    }
  } else {
    const product = products.find((p) => p.name);
    if (!product) return new Map();
    const name = tidy(product.name).replace(/ Main \(\d{4}\)$/, "");
    if (kind === "watch") {
      for (const [key, amounts] of pricesByKey(text, /"(watch_cases-[a-z0-9-]+)":\{/g)) {
        const option = watchOption(key);
        for (const amount of amounts) add(name, option, `${option}, with the cheapest band`, amount, null);
      }
    } else if (kind === "vision") {
      // The key has the release year, so different generations can't be mixed.
      for (const [key, amounts] of pricesByKey(text, /"(apple_vision_pro_\d{4}-\d+(?:gb|tb))":\{/g)) {
        const [, year, size] = key.match(/_(\d{4})-(.+)$/);
        for (const amount of amounts) add(`${name} (${year})`, size.toUpperCase(), size.toUpperCase(), amount, null);
      }
    } else {
      for (const offer of [].concat(product.offers ?? [])) {
        if (offer["@type"] === "Offer" && offer.price) add(name, "", "All colors", offer.price, offer.sku ?? null);
      }
    }
  }

  return new Map([...groups].map(([key, { items, ...model }]) => {
    if (items.some((item) => !(item.price > 0)) || new Set(items.map((item) => item.price)).size !== 1) {
      return [key, { ...model, error: "colors or page data have different prices" }];
    }
    // Pick the same color everywhere: the first in A-Z order.
    const bases = [...new Set(items.filter((item) => item.sku).map((item) => item.sku.slice(0, 5)))];
    const [first] = items.sort((a, b) => (a.color < b.color ? -1 : a.color > b.color ? 1 : 0));
    return [key, { ...model, price: first.price, sku: first.sku, bases }];
  }));
}

// Names like "iPad" and "HomePod" don't say which generation they are, and a country may still sell
// the older one. Their product codes must match the US codes. Cellular codes can differ by country,
// so the same Wi-Fi model is checked instead. iPhone codes also differ, but their names say the
// generation. Watch and Vision Pro have no codes here, but their names or keys say it too.
export function sameGeneration(category, key, models, usModels) {
  if (category === "phone" || models.get(key)?.bases?.length === 0) return true;
  const checked = key.replace("Wi-Fi + Cellular", "Wi-Fi");
  const usBases = usModels.get(checked)?.bases ?? [];
  return (models.get(checked)?.bases ?? []).some((base) => usBases.includes(base));
}
