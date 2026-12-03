// Finds Apple's standard Mac models and their exact codes, then writes scripts/apple-macs.json.
// Run it when Apple releases new Macs, then run update-prices.mjs: node scripts/find-macs.mjs
// Custom-built Macs have no standard code, so they can't be matched between countries.
import { rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { slug } from "./apple-ranges.mjs";

const SHOP = "https://www.apple.com/shop/buy-mac";
const FAMILIES = ["macbook-neo", "macbook-air", "macbook-pro", "macbook-pro-proled-xdr", "imac", "mac-mini", "mac-studio"];
const COLORS = "silver|starlight|midnight|sky-blue|space-black|space-gray|blue|pink|purple|green|orange|yellow|red|indigo|blush|citrus|teal|gold";
const withoutColor = (path) => path.replace(new RegExp(`(^|-)(${COLORS})(?=-|$)`, "g"), "").replace(/^-/, "");

// Turns page titles and codes into catalog entries. Custom-built Macs (no code) are left out.
export function toEntries(pages) {
  const entries = pages.filter((page) => page.sku).map(({ title, sku }) => {
    const parts = title.replace(/&nbsp;| /g, " ").replace(/^(Buy|Shop) /, "").replace(/ - Apple$/, "").split(", ");
    const find = (pattern) => parts.map((part) => part.match(pattern)?.[1]).find(Boolean);
    const product = parts[0].replace(" with PROLED XDR Display", " PROLED");
    const memory = find(/^(\d+GB) memory$/);
    const storage = find(/^(\d+(?:GB|TB)) storage$/) ?? find(/^(\d+(?:GB|TB))$/);
    if (!storage) throw new Error(`can't read this title: ${title}`);
    const nano = /nano-texture/i.test(title) ? "nano-texture glass" : null;
    const cpu = find(/^(\d+-core CPU)$/);
    const name = [product, find(/^(\d+-inch)$/), find(/^(.+) Chip$/)].filter(Boolean).join(" ");
    return {
      base: sku.slice(0, 5), name, cpu, title: [memory, storage].filter(Boolean),
      category: /^MacBook/.test(product) ? "laptop" : "desktop",
      option: [[memory, storage].filter(Boolean).join(" / "), nano].filter(Boolean).join(", "),
      spec: [cpu, find(/^(\d+-core GPU)$/), memory, storage, nano].filter(Boolean).join(", "),
    };
  });
  const count = (entry) => entries.filter((e) => e.name === entry.name && e.option === entry.option).length;
  return entries
    .map((entry) => ({ ...entry, option: count(entry) > 1 && entry.cpu ? `${entry.option}, ${entry.cpu}` : entry.option }))
    .map(({ cpu, ...entry }) => ({ id: slug(`${entry.name} ${entry.option}`), family: slug(entry.name), ...entry }));
}

async function getText(url) {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  // Stop on any error. Do not retry or work around refusals.
  if (response.status !== 200) throw new Error(`HTTP ${response.status} from ${url}. The Mac list was not changed.`);
  return response.text();
}

async function main() {
  const specs = new Map();
  for (const family of FAMILIES) {
    const text = await getText(`${SHOP}/${family}`);
    for (const [, path] of text.matchAll(new RegExp(`/shop/buy-mac/${family}/([a-z0-9-]+)`, "g"))) {
      const key = `${family}/${withoutColor(path)}`;
      if (!specs.has(key)) specs.set(key, `${family}/${path}`);
    }
  }
  const pages = [];
  for (const path of specs.values()) {
    const text = await getText(`${SHOP}/${path}`);
    const title = text.match(/<title[^>]*>([^<]*)/)?.[1]?.trim() ?? "";
    const sku = text.match(/"@type":"Offer"[^{}]*"sku":"([A-Z0-9]{5}LL\/A)"/)?.[1] ?? null;
    pages.push({ title, sku });
    console.log(sku ?? "custom", title);
  }
  const entries = toEntries(pages);
  if (entries.length < 20) throw new Error(`Only ${entries.length} Macs found, so the list was not changed.`);
  const out = fileURLToPath(new URL("./apple-macs.json", import.meta.url));
  await writeFile(`${out}.tmp`, `${JSON.stringify(entries, null, 1)}\n`);
  await rename(`${out}.tmp`, out);
  console.log(`Saved ${entries.length} Macs.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
