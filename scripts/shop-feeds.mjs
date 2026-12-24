import { objectAt, slug } from "./apple-ranges.mjs";
import { DJI_FAMILIES, comboName } from "./dji-ranges.mjs";

// Shops that publish their whole product list in one file, with Apple's or DJI's own codes.
// Every product we list is looked up by its exact code, so nothing has to be added by hand.
// To add a shop: open BASE/products.json and check that its "sku" values are Apple codes
// (like MDHE4ZP/A) or barcodes. DirectD uses its own codes, so `djiNames` matches its DJI combos by
// the full product and combo name instead. Its Apple items are left out.
export const SHOP_FEEDS = [
  { country: "my", store: "Switch", base: "https://www.switch.com.my" },
  { country: "my", store: "Urban Republic", base: "https://www.urbanrepublic.com.my" },
  { country: "my", store: "DirectD", base: "https://directd.com.my", djiNames: true },
  { country: "th", store: "iStudio by SPVi", base: "https://www.istudiobyspvi.com" },
];

// The end of an Apple code only says the country, so the first five characters identify the model.
export function feedCode(sku) {
  const code = String(sku ?? "").trim().toUpperCase().split("_")[0];
  if (/^[A-Z0-9]{5}[A-Z]{1,2}\/A$/.test(code)) return code.slice(0, 5);
  return /^69\d{11}$/.test(code) ? code : null;
}

const NOT_NEW = /\b(used|pre-?owned|refurbished|open[ -]?box|demo|display unit)\b/i;

// A DJI combo's full name, like "DJI Mini 5 Pro | Fly More Combo (DJI RC 2)". The product title must be
// exactly one of ours, with or without "DJI" in front and "Drone" at the end.
export const djiKey = (name, option) => `${name} | ${option}`;
function djiNameKey(product, variant) {
  const plain = (text) => text.trim().toLowerCase().replace(/^dji /, "").replace(/ drone$/, "");
  const family = DJI_FAMILIES.find(({ name }) => plain(name) === plain(product.title));
  return family ? djiKey(family.name, comboName(family.name, variant.title)) : null;
}

// Returns a Map: code (or DJI name) -> list of items for sale under it.
export function parseFeed(products, djiNames = false) {
  const found = new Map();
  for (const product of products) {
    for (const variant of product.variants) {
      const code = djiNames ? djiNameKey(product, variant) : feedCode(variant.sku);
      const price = Number(variant.price);
      if (!code || !(price > 0) || NOT_NEW.test(`${product.title} ${variant.title}`)) continue;
      found.set(code, [...(found.get(code) ?? []), { sku: djiNames ? null : String(variant.sku).trim().split("_")[0], price,
        inStock: variant.available === true, handle: product.handle, variantId: variant.id }]);
    }
  }
  return found;
}

// One model can have a code for each color. Prefer a color that is in stock, then the lowest price.
export function pickItem(feed, codes) {
  const items = codes.flatMap((code) => feed.get(code) ?? []);
  return items.sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.price - b.price)[0] ?? null;
}

// BIG Camera (Thailand) has one page for each DJI product, with every combo's name and price in it.
// Sold-out combos have no price. Returns a Map: DJI name in lower case -> { price }.
export const BIG_CAMERA = "https://www.bigcamera.co.th";
export const bigCameraPage = (name) => `${BIG_CAMERA}/${slug(name.startsWith("DJI ") ? name : `DJI ${name}`)}`;
export function parseBigCamera(name, html) {
  const start = html.indexOf('"jsonConfig":{');
  if (start < 0) return new Map();
  const { attributes, optionPrices } = objectAt(html, start + '"jsonConfig":'.length);
  const groups = Object.values(attributes);
  if (groups.length !== 1) return new Map(); // two choices, such as combo and color, aren't one exact name
  return new Map(groups[0].options
    .filter((o) => o.products.length === 1 && optionPrices[o.products[0]]?.finalPrice.amount > 0)
    .map((o) => [djiKey(name, comboName(name, o.label)).toLowerCase(),
      { price: optionPrices[o.products[0]].finalPrice.amount }]));
}
