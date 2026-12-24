// Run with: node --test scripts/test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { familyChoices } from "../scripts/choices.mjs";
import { comboName, parseDjiShop, parseDjiStore } from "../scripts/dji-ranges.mjs";
import { objectAt, parseRange, sameGeneration } from "../scripts/apple-ranges.mjs";
import { toEntries } from "../scripts/find-macs.mjs";
import { djiKey, feedCode, parseBigCamera, parseFeed, pickItem } from "../scripts/shop-feeds.mjs";
import { oddPrices } from "../scripts/price-check.mjs";
import { cheapest, convert, guessHome, homeSaving, isFresh, pickVersion } from "../public/calc.js";

const rates = { INR: 1, THB: 0.4, USD: 0.01 };
const now = Date.parse("2026-11-30T12:00:00Z");
const offer = (price, extra = {}) =>
  ({ price, currency: "THB", inStock: true, checkedAt: "2026-11-30T10:00:00Z", ...extra });

test("converts through INR and rejects unknown currencies", () => {
  assert.equal(convert(400, "THB", "INR", rates), 1000);
  assert.equal(convert(400, "THB", "USD", rates), 10);
  assert.equal(convert(400, "XXX", "INR", rates), null);
});

test("old, future and undated prices are not fresh", () => {
  assert.equal(isFresh(offer(1), now), true);
  assert.equal(isFresh(offer(1, { checkedAt: "2026-11-26T10:00:00Z" }), now), false);
  assert.equal(isFresh(offer(1, { checkedAt: "2026-12-05T10:00:00Z" }), now), false);
  assert.equal(isFresh(offer(1, { checkedAt: "bad" }), now), false);
});

test("cheapest ignores old and out-of-stock prices, but allows unknown stock", () => {
  const best = cheapest([offer(100, { inStock: false }), offer(200, { checkedAt: "2026-01-01T00:00:00Z" }),
    offer(500), offer(400, { inStock: null })], rates, now);
  assert.equal(best.offer.price, 400);
  assert.equal(cheapest([], rates, now), null);
});

const india = (item) => homeSaving({ home: "in", brand: "Apple", rates, ...item });
const us = (item) => homeSaving({ home: "us", brand: "Apple", category: "phone", rates, ...item });

test("India: a laptop has no duty, but the card fee and other costs count", () => {
  const r = india({ category: "laptop", foreignInr: 200000, homeInr: 250000, cardFee: 3, dutyRate: 35, otherCosts: 1000 });
  assert.deepEqual([r.duty, r.total, r.saving, r.dutyUnknown, r.taxUnknown], [0, 207000, 43000, false, false]);
});

test("India: duty on other items applies only above the allowance and is never guessed", () => {
  const item = { category: "phone", foreignInr: 100000, homeInr: 120000 };
  assert.equal(india(item).dutyUnknown, true);
  assert.equal(india({ ...item, dutyRate: 20 }).duty, 5000);
  assert.equal(india({ ...item, dutyRate: 0 }).dutyUnknown, false);
  assert.equal(india({ ...item, foreignInr: 75000 }).dutyUnknown, false);
});

test("US: $800 allowance, no laptop exemption, sales tax on the US price, costs in dollars", () => {
  // 1 USD = 100 INR here, so this is $1,000 abroad and $1,200 in the US.
  const item = { foreignInr: 100000, homeInr: 120000 };
  assert.deepEqual([us(item).dutyUnknown, us(item).taxUnknown, us(item).saving], [true, true, 20000]);
  const r = us({ ...item, category: "laptop", dutyRate: 10, salesTax: 5, otherCosts: 20 });
  assert.ok(Math.abs(r.excess - 20000) < 0.01 && Math.abs(r.duty - 2000) < 0.01);
  assert.ok(Math.abs(r.homeTotal - 126000) < 0.01 && Math.abs(r.total - 104000) < 0.01);
  assert.equal(us({ ...item, foreignInr: 79000 }).dutyUnknown, false);
  assert.equal(us({ ...item, salesTax: 0 }).taxUnknown, false);
});

test("restricted products never show a saving, and neither do missing prices", () => {
  const price = { foreignInr: 1, homeInr: 100 };
  assert.deepEqual(india({ ...price, category: "drone", brand: "DJI" }), { status: "restricted" });
  assert.equal(india({ ...price, category: "camera", brand: "DJI" }).status, "ok");
  for (const category of ["drone", "camera", "audio"]) {
    assert.deepEqual(us({ ...price, category, brand: "DJI" }), { status: "restricted" });
  }
  assert.deepEqual(india({ category: "camera", foreignInr: 1 }), { status: "no-price" });
});

test("the first home country guess uses only the time zone and language", () => {
  assert.equal(guessHome("Asia/Calcutta", "en-US"), "in");
  assert.equal(guessHome("America/New_York", "en-US"), "us");
  assert.equal(guessHome("America/Indiana/Knox", "es-US"), "us");
  assert.equal(guessHome("America/New_York", "fr-CA"), "none");
  assert.equal(guessHome("America/Toronto", "en-US"), "none");
  assert.equal(guessHome("Asia/Tokyo", "en-US"), "none");
  assert.equal(guessHome(undefined, undefined), "none");
});

test("sizes in a family have different labels and no shared model codes", async () => {
  const { products } = await import("./catalog.mjs");
  assert.equal(new Set(products.map((p) => p.id)).size, products.length);
  for (const family of new Set(products.map((p) => p.family).filter(Boolean))) {
    const sizes = products.filter((p) => p.family === family);
    assert.equal(new Set(sizes.map((p) => p.option)).size, sizes.length, family);
    const codes = sizes.flatMap((p) => [...new Set(p.sources.filter((s) => s.type === "apple").map((s) => s.sku))]);
    assert.equal(new Set(codes).size, codes.length, family);
  }
});

const item = (sku, price, name) =>
  `{"partNumber":"${sku}","price":{"fullPrice":${price}},"category":"x","name":"${name}"}`;

test("Apple ranges: colors are combined only when their prices are the same", () => {
  const page = [item("MAAA4LL/A", "929.00", "iPhone 17 256GB White"), item("MBBB4LL/A", "929.00", "iPhone 17 256GB Black"),
    item("MCCC4LL/A", "1129.00", "iPhone 17 512GB White"), item("MDDD4LL/A", "1.00", "iPhone 17 512GB Black")].join(",");
  const models = parseRange({ kind: "list", category: "phone" }, page, []);
  assert.deepEqual([models.get("iPhone 17 256GB").price, models.get("iPhone 17 256GB").sku], [929, "MBBB4LL/A"]);
  assert.ok(models.get("iPhone 17 512GB").error);
});

test("Apple ranges: iPad and display options are read from the full name", () => {
  const ipads = parseRange({ kind: "list", category: "tablet" },
    item("MAAA4LL/A", "999.00", "11-inch iPad Pro Wi\u2011Fi 256GB with standard glass - Silver"), []);
  const { name, option } = ipads.get("11-inch iPad Pro Wi-Fi 256GB, standard glass");
  assert.deepEqual([name, option], ["11-inch iPad Pro", "Wi-Fi 256GB, standard glass"]);
  const displays = parseRange({ kind: "list", category: "display" },
    [item("MAAA4LL/A", "10.00", "Studio Display - Standard glass - Tilt stand"),
      item("MBBB4LL/A", "20.00", "Studio Display - Standard glass - Height stand")].join(","), []);
  assert.equal(displays.size, 2);
});

test("Apple ranges: watch prices keep the size, material, connection and generation", () => {
  const page = '"watch_cases-aluminum-42mm-gpscell":{"note":"a } in text","amount":499.00,"more":{"amount":1}}';
  const range = { kind: "watch", category: "watch" };
  const key = "Apple Watch Series 12 42mm aluminum, GPS + Cellular";
  assert.equal(parseRange(range, page, [{ name: "Apple Watch Series 12" }]).get(key).price, 499);
  assert.equal(parseRange(range, page, [{ name: "Apple Watch Series 11" }]).has(key), false);
});

test("an older generation with the same name is never matched", () => {
  const models = (wifi, cellular) => new Map([["iPad Wi-Fi 128GB", { bases: [wifi] }],
    ["iPad Wi-Fi + Cellular 128GB", { bases: [cellular] }]]);
  const us = models("MNEW4", "MCEL4");
  const check = (key, other) => sameGeneration("tablet", key, other, us);
  assert.equal(check("iPad Wi-Fi 128GB", models("MNEW4", "MCEL4")), true);
  assert.equal(check("iPad Wi-Fi + Cellular 128GB", models("MNEW4", "MCHN4")), true);
  assert.equal(check("iPad Wi-Fi 128GB", models("MOLD3", "MCEL4")), false);
  assert.equal(check("iPad Wi-Fi + Cellular 128GB", models("MOLD3", "MCEL4")), false);
});

test("Mac options are different within a family, and custom-built Macs are left out", () => {
  const imac = (cpu, sku, glass = "Standard glass") => ({ sku,
    title: `Buy iMac, 24-inch, M6 Chip, ${cpu}-core CPU, 10-core GPU, Green, ${glass}, 16GB memory, 256GB storage - Apple` });
  const entries = toEntries([imac(10, "MAAA4LL/A"), imac(12, "MBBB4LL/A"), imac(12, "MCCC4LL/A", "Nano-texture glass"), imac(12, null)]);
  assert.deepEqual(entries.map((e) => e.option),
    ["16GB / 256GB, 10-core CPU", "16GB / 256GB, 12-core CPU", "16GB / 256GB, nano-texture glass"]);
  assert.ok(entries.every((e) => e.name === "iMac 24-inch M6" && e.category === "desktop"));
});

test("DJI combo names are short and the same in both shops", () => {
  const cases = [["DJI Air 3S", "DJI Air 3S (DJI RC-N3)", "Standard (DJI RC-N3)"],
    ["DJI Mini 5 Pro", "DJI Mini 5 Pro Fly More Combo Plus (DJl RC2)", "Fly More Combo Plus (DJI RC 2)"],
    ["DJI Mavic 4 Pro", "DJI Mavic 4 Pro Fly More Combo(DJI RC 2)", "Fly More Combo (DJI RC 2)"],
    ["DJI Neo 2", "Neo 2 (Drone Only)", "Drone Only"], ["DJI Lito X1", "DJI Lito X1", "Standard"],
    ["Osmo Pocket 3", "Osmo Pocket 3 / No Add-On", "Standard"],
    ["Osmo Pocket 4P", "Pearl White / Osmo Pocket 4P Vlog Combo / No Add-On", "Vlog Combo, Pearl White"],
    ["Osmo Pocket 4P", "Osmo Pocket 4P Vlog Combo White", "Vlog Combo, Pearl White"],
    ["Osmo Nano", "Osmo Nano Standard Combo (64 GB)", "Standard Combo (64GB)"],
    ["DJI Mic Mini 2", "DJI Mic Mini 2 (1 TX + 1 RX)", "1 TX + 1 RX"]];
  for (const [family, title, expected] of cases) assert.equal(comboName(family, title), expected);
});

test("DJI stores are read by barcode, and combos that aren't for sale are left out", () => {
  const entry = (ean, price, buyNow) => JSON.stringify({ id: 1, slug: "dji-air-3s", ean, title: "a } in text", price, actions: { buyNow } });
  const page = `${entry("6941565989949", 150480, true)},${entry("6941565989925", 188100, false)},${entry("6941565971142", 0, true)}`;
  const combos = parseDjiStore(page, objectAt);
  assert.deepEqual([combos.size, combos.get("6941565989949").inStock, combos.get("6941565989925").inStock], [2, true, false]);
  const shop = parseDjiShop([{ handle: "osmo-pocket-4", variants: [
    { id: 1, sku: "6937224133099_Website", title: "A", price: "15500.00", available: true },
    { id: 2, sku: null, title: "With care plan", price: "1.00", available: true }] }]);
  assert.deepEqual([shop.size, shop.get("6937224133099").price], [1, 15500]);
});

test("choices are labeled, complete and unique", () => {
  const ipad = (option) => ({ id: option, family: "ipad", brand: "Apple", category: "tablet", option });
  const ipads = familyChoices([ipad("Wi-Fi 256GB, standard glass"), ipad("Wi-Fi + Cellular 1TB, nano-texture glass")]);
  assert.deepEqual(ipads.get("Wi-Fi + Cellular 1TB, nano-texture glass"),
    { Storage: "1TB", Connection: "Wi-Fi + Cellular", "Screen glass": "Nano-texture" });
  const drone = (option) => ({ id: option, family: "drone", brand: "DJI", category: "drone", option });
  assert.deepEqual(familyChoices([drone("Standard (DJI RC-N3)"), drone("Fly More Combo (DJI RC 2)")]).get("Fly More Combo (DJI RC 2)"),
    { Combo: "Fly More Combo", Controller: "DJI RC 2" });
  // One combo has no controller, so the controller stays in the combo name.
  assert.deepEqual(familyChoices([drone("Standard"), drone("Fly More Combo (DJI RC 2)")]).get("Fly More Combo (DJI RC 2)"),
    { Combo: "Fly More Combo (DJI RC 2)" });
});

test("placeholder prices are found, but normal differences and unclear cases are kept", () => {
  const at = (...prices) => prices.map((price) => ({ price, currency: "INR" }));
  assert.deepEqual(oddPrices(at(207344, 1387757, 264999, 248112), rates).map((o) => o.price), [1387757]);
  assert.deepEqual(oddPrices(at(100000, 1, 110000), rates).map((o) => o.price), [1]);
  assert.deepEqual(oddPrices(at(27853, 39900, 41000), rates), []);
  assert.deepEqual(oddPrices(at(100, 1000), rates), []);
});

test("collected prices have no odd prices", async () => {
  const data = JSON.parse(await readFile(new URL("../public/data/prices.json", import.meta.url), "utf8"));
  for (const p of data.products) assert.deepEqual(oddPrices(p.offers, data.rates), [], p.id);
});

test("changing one choice keeps the others when it can", () => {
  const version = (Storage, Connection, Glass) => ({ id: `${Storage}${Connection}${Glass}`, choices: { Storage, Connection, Glass } });
  const all = [version("256GB", "Wi-Fi", "Standard"), version("1TB", "Wi-Fi", "Standard"), version("1TB", "Cellular", "Nano"),
    version("1TB", "Wi-Fi", "Nano")];
  assert.equal(pickVersion(all, all[0], "Storage", "1TB"), all[1]);
  assert.equal(pickVersion(all, all[0], "Glass", "Nano"), all[3]);
  assert.equal(pickVersion(all, all[0], "Storage", "9TB"), all[0]);
});

test("every collected family can be chosen by its labels", async () => {
  const { products } = JSON.parse(await readFile(new URL("../public/data/prices.json", import.meta.url), "utf8"));
  for (const family of Map.groupBy(products, (p) => p.family ?? p.id).values()) {
    const seen = new Set(family.map((p) => JSON.stringify(p.choices)));
    assert.ok(family.length === 1 || (seen.size === family.length && !seen.has(undefined)), family[0].name);
  }
});

test("collected prices use the right currency, a secure link and no duplicate stores", async () => {
  const expected = { in: "INR", jp: "JPY", id: "IDR", cn: "CNY", my: "MYR", ae: "AED", th: "THB", vn: "VND", us: "USD" };
  const data = JSON.parse(await readFile(new URL("../public/data/prices.json", import.meta.url), "utf8"));
  for (const product of data.products) {
    assert.equal(new Set(product.offers.map((o) => o.key)).size, product.offers.length, product.id);
    for (const o of product.offers) {
      assert.equal(o.currency, expected[o.country], `${product.id} ${o.key}`);
      assert.ok(o.price > 0 && o.url.startsWith("https://"), `${product.id} ${o.key}`);
    }
  }
});

test("shop lists are matched by exact code, never by name", () => {
  assert.deepEqual(["MDHE4ZP/A", "mg6l4x/a", "6937224133099_Web", "MGFA4", "2025-iPad-A16-MD4D4ZP/A-BLUE", "8886463688755", null]
    .map(feedCode), ["MDHE4", "MG6L4", "6937224133099", null, null, null, null]);
  const variant = (id, sku, price, available, title = "Default Title") => ({ id, sku, price, available, title });
  const feed = parseFeed([
    { handle: "a", title: "iPhone 17", variants: [variant(1, "MAAA4X/A", "4000.00", false), variant(2, "MBBB4X/A", "4200.00", true)] },
    { handle: "b", title: "iPhone 17 (Demo unit)", variants: [variant(3, "MAAA4X/A", "1000.00", true)] },
    { handle: "c", title: "iPhone 17", variants: [variant(4, "MCCC4X/A", "0.00", true)] }]);
  // An in-stock color wins over a cheaper one that is sold out. Demo units and zero prices are left out.
  assert.equal(pickItem(feed, ["MAAA4", "MBBB4"]).variantId, 2);
  assert.equal(pickItem(feed, ["MAAA4"]).price, 4000);
  assert.equal(pickItem(feed, ["MCCC4"]), null);
});

test("shops without DJI barcodes need the exact product and combo name", () => {
  const variant = (id, title) => ({ id, sku: "own-code", price: "4599.00", available: true, title });
  const feed = parseFeed([
    { handle: "m", title: "DJI Mini 5 Pro", variants: [variant(1, "DJI Mini 5 Pro Fly More Combo (DJI RC 2)"),
      variant(2, "DJI Mini 5 Pro Fly More Combo Plus (DJI RC 2)")] },
    { handle: "x", title: "DJI Mini 5 Pro Battery", variants: [variant(3, "Default Title")] }], true);
  assert.equal(pickItem(feed, [djiKey("DJI Mini 5 Pro", "Fly More Combo (DJI RC 2)")]).variantId, 1);
  assert.equal(feed.size, 2);
  const page = (options, prices) => `x "jsonConfig":${JSON.stringify({ attributes: { 517: { options } }, optionPrices: prices })},"y"`;
  const combos = parseBigCamera("DJI Mini 5 Pro", page(
    [{ label: "DJI Mini 5 Pro Fly More Combo (DJI RC2)", products: ["1"] }, { label: "DJI Mini 5 Pro", products: [] }],
    { 1: { finalPrice: { amount: 34990 } } }));
  assert.deepEqual([...combos], [["dji mini 5 pro | fly more combo (dji rc 2)", { price: 34990 }]]);
});
