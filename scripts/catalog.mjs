import { readFileSync } from "node:fs";
import { slug as toId } from "./apple-ranges.mjs";

// What to compare and where to read it. Every source must point to one exact model.
const apple = (codes) => Object.entries(codes).map(([country, sku]) =>
  ({ type: "apple", country, store: "Apple Store", official: true, sku }));

const mac = (base) => apple({
  in: `${base}HN/A`, jp: `${base}J/A`, cn: `${base}CH/A`, my: `${base}ZP/A`,
  ae: `${base}AB/A`, th: `${base}TH/A`, vn: `${base}SA/A`, us: `${base}LL/A`,
});

const shopify = (country, store, base, handle, sku, official = false) =>
  ({ type: "shopify", country, store, official, base, handle, sku });
const machines = (handle, sku) => shopify("my", "Machines", "https://www.machines.com.my", handle, sku);
const istudio = (handle, sku) => shopify("th", "iStudio", "https://www.istudio.store", handle, sku);

const cellphones = (slug, name) => ({
  type: "jsonld", country: "vn", store: "CellphoneS", official: false, name,
  url: `https://cellphones.com.vn/${slug}.html`, sku: slug, transport: "curl",
});

// Hello Store puts OLB- before some Apple codes. `model` is the plain Apple code shown on the site.
const hello = (handle, sku) => ({
  ...shopify("id", "Hello Store", "https://www.hellostore.id", handle, sku), model: sku.replace(/^OLB-/, ""),
});
// iBox uses its own product numbers, so the full product name must match as well.
const ibox = (slug, sku, name) => ({
  type: "ibox", country: "id", store: "iBox", official: false, sku, name,
  url: `https://ibox.co.id/product/${slug}`,
});
const jsonld = (country, store, url, sku, name, model) =>
  ({ type: "jsonld", country, store, official: false, url, sku, name, model });
const jumbo = (slug, sku, name, model) =>
  jsonld("ae", "Jumbo", `https://www.jumbo.ae/${slug}.html`, sku, name, model);
// "^...$" keeps Doran's bundles out: their names have extra words after the product name.
const doran = (slug, name) =>
  jsonld("id", "Doran Gadget", `https://dorangadget.com/p/${slug}/`, undefined, name);
const jib = (id, sku, name) =>
  jsonld("th", "JIB", `https://www.jib.co.th/web/product/readProduct/${id}`, sku, name);
const didongviet = (slug, sku, name) =>
  jsonld("vn", "Di Động Việt", `https://didongviet.vn/thiet-bi-cong-nghe/${slug}.html`, sku, name);
// `model` is Apple's code, which must match the model number on Croma's page.
const croma = (slug, sku, name, model) => ({
  type: "croma", country: "in", store: "Croma", official: false, sku, name, model,
  url: `https://www.croma.com/${slug}/p/${sku}`,
});

const virgin = (sku, name) =>
  jsonld("ae", "Virgin Megastore", `https://www.virginmegastore.ae/en/p/${sku}`, sku, name);
// `modelNumber` must match Croma's page too, but isn't an official code, so the site doesn't show it.
const cromaKit = (slug, sku, name, modelNumber) => ({ ...croma(slug, sku, name), modelNumber });
// One DJI combo. Its sources also get the barcode, so a page with a different barcode is rejected.
const kit = (name, category, option, barcode, sources, id = toId(`${name} ${option}`)) => ({
  id, family: toId(name), brand: "DJI", category, name, option, spec: option, barcode,
  sources: sources.map((source) => ({ ...source, barcode })),
});

// Products with the same `family` are sizes of one product. `option` is the size shown to visitors.
// Each size has its own exact codes, so prices for different sizes can never be mixed.
const AIR_IBOX = "apple-macbook-air-13-inci-m5-2026-10c-cpu";
const AIR_JUMBO = "apple-macbook-air-2025-13-inch-m5-chip-with-10-core-cpu-and";
const air = { family: "macbook-air-13-inch-m5", brand: "Apple", category: "laptop", name: "MacBook Air 13-inch M5" };
const iphone17 = { family: "iphone-17", brand: "Apple", category: "phone", name: "iPhone 17" };
const iphone18 = { family: "iphone-18-pro", brand: "Apple", category: "phone", name: "iPhone 18 Pro" };
const ipad = { family: "11-inch-ipad-air", brand: "Apple", category: "tablet", name: "11-inch iPad Air" };

// Apple's own iPhone and iPad prices come from apple-ranges.mjs. They are added to a product below
// when its name and option are exactly the same. Only other shops are listed here.
const listed = [
  {
    ...air, id: "macbook-air-13-m5-16-512", option: "16GB / 512GB",
    spec: "10-core CPU, 8-core GPU, 16GB, 512GB", title: ["16GB", "512GB"],
    sources: [...mac("MDHE4"), machines("13-inch-macbook-air-mdhe4zp-a", "MDHE4ZP/A"),
      istudio("13-inch-macbook-air-mdhe4th-a", "MDHE4TH/A"),
      cellphones("macbook-air-13-m5-10-cpu-8-gpu-16gb-512gb"),
      hello("macbook-air-13-inci", "MDHE4ID/A"),
      ibox(`${AIR_IBOX}-8c-gpu-16gb-512gb-midnight`, "8100261692",
        "^13-inch MacBook Air: Apple M5 chip with 10-core CPU and 8-core GPU, 16GB, 512GB SSD"),
      jumbo(`${AIR_JUMBO}-8-core-gpu-16gb-ram-512gb-ssd-arabic-midnight-mdhe4ab-a`,
        "MDHE4AB/A", "16GB RAM, 512GB SSD", "MDHE4AB/A"),
      croma("apple-macbook-air-13-6-inch-m5-16gb-512gb-macos-tahoe-midnight-", "324343",
        "MacBook Air \\(13\\.6 inch, M5, 16GB, 512GB", "MDHE4HN/A")],
  },
  {
    ...air, id: "macbook-air-13-m5-16-1tb", option: "16GB / 1TB",
    spec: "10-core CPU, 10-core GPU, 16GB, 1TB", title: ["16GB", "1TB"],
    sources: [...mac("MDHF4"), machines("13-inch-macbook-air-mdhf4zp-a", "MDHF4ZP/A"),
      cellphones("macbook-air-13-m5-10-cpu-10-gpu-16gb-1tb"),
      hello("macbook-air-13-inci", "MDHF4ID/A"),
      ibox(`${AIR_IBOX}-10c-gpu-16gb-1tb-midnight`, "8100261696",
        "^13-inch MacBook Air: Apple M5 chip with 10-core CPU and 10-core GPU, 16GB, 1TB SSD"),
      jumbo(`${AIR_JUMBO}-10-core-gpu-16gb-ram-1tb-ssd-arabic-midnight-mdhf4ab-a`,
        "MDHF4AB/A", "16GB RAM, 1TB SSD", "MDHF4AB/A"),
      croma("apple-macbook-air-13-6-inch-m5-16gb-1tb-macos-tahoe-midnight-", "324346",
        "MacBook Air \\(13\\.6 inch, M5, 16GB, 1TB", "MDHF4HN/A")],
  },
  {
    ...air, id: "macbook-air-13-m5-24-1tb", option: "24GB / 1TB",
    spec: "10-core CPU, 10-core GPU, 24GB, 1TB", title: ["24GB", "1TB"],
    sources: [...mac("MDHG4"), machines("13-inch-macbook-air-mdhg4zp-a", "MDHG4ZP/A"),
      istudio("13-inch-macbook-air-mdhg4th-a", "MDHG4TH/A"),
      cellphones("macbook-air-13-m5-10-cpu-10-gpu-24gb-1tb"),
      hello("macbook-air-13-inci", "MDHG4ID/A"),
      ibox(`${AIR_IBOX}-10c-gpu-24gb-1tb-midnight`, "8100261700",
        "^13-inch MacBook Air: Apple M5 chip with 10-core CPU and 10-core GPU, 24GB, 1TB SSD"),
      jumbo(`${AIR_JUMBO}-10-core-gpu-24gb-ram-1tb-ssd-arabic-midnight-mdhg4ab-a`,
        "MDHG4AB/A", "24GB RAM, 1TB SSD", "MDHG4AB/A"),
      croma("apple-macbook-air-13-6-inch-m5-24gb-1tb-macos-tahoe-midnight-", "324350",
        "MacBook Air \\(13\\.6 inch, M5, 24GB, 1TB", "MDHG4HN/A")],
  },
  {
    id: "macbook-pro-14-m5-pro-24-1tb", family: "macbook-pro-14-inch-m5-pro", option: "24GB / 1TB", brand: "Apple", category: "laptop",
    name: "MacBook Pro 14-inch M5 Pro", spec: "15-core CPU, 16-core GPU, 24GB, 1TB", title: ["24GB", "1TB"],
    sources: [...mac("MGDR4"), machines("14-inch-macbook-pro-m5-pro-mgdr4zp-a", "MGDR4ZP/A"),
      istudio("14-inch-macbook-pro-m5-pro-mgdr4th-a", "MGDR4TH/A"),
      cellphones("macbook-pro-14-m5-pro-15cpu-16-gpu-24gb-1tb"),
      hello("macbook-pro-m5-14-inci-chip-m5-pro-dan-m5-max", "MGDR4ID/A"),
      ibox("apple-macbook-pro-14-inci-m5-pro-2026-15c-cpu-16c-gpu-24gb-1tb-space-black", "8100261715",
        "^14-inch MacBook Pro: Apple M5 Pro chip with 15-core CPU and 16-core GPU, 24GB, 1TB SSD"),
      croma("apple-macbook-pro-14-2-inch-m5-pro-24gb-1tb-macos-tahoe-space-black-", "324283",
        "MacBook Pro \\(14\\.2 inch, M5 Pro, 24GB, 1TB", "MGDR4HN/A")],
  },
  {
    id: "macbook-pro-16-m5-pro-24-1tb", family: "macbook-pro-16-inch-m5-pro", option: "24GB / 1TB", brand: "Apple", category: "laptop",
    name: "MacBook Pro 16-inch M5 Pro", spec: "18-core CPU, 20-core GPU, 24GB, 1TB",
    title: ["24GB", "1TB"],
    sources: [...mac("MGEA4"), machines("16-inch-macbook-pro-m5-pro-mgea4zp-a", "MGEA4ZP/A"),
      istudio("16-inch-macbook-pro-m5-pro-mgea4th-a", "MGEA4TH/A"),
      cellphones("macbook-pro-16-m5-pro-18cpu-20-gpu-24gb-1tb"),
      hello("macbook-pro-16-inci-chip-m5-pro-dan-m5-max", "MGEA4ID/A"),
      ibox("apple-macbook-pro-16-inci-m5-pro-2026-18c-cpu-20c-gpu-24gb-1tb-space-black", "8100261722",
        "^16-inch MacBook Pro: Apple M5 Pro chip with 18-core CPU and 20-core GPU, 24GB, 1TB SSD"),
      croma("apple-macbook-pro-16-2-inch-m5-pro-24gb-1tb-macos-tahoe-space-black-", "324322",
        "MacBook Pro \\(16\\.2 inch, M5 Pro, 24GB, 1TB", "MGEA4HN/A")],
  },
  // iPhone codes differ by country, so the site warns about regional hardware.
  {
    ...iphone17, id: "iphone-17-256", option: "256GB", spec: "256GB, SIM-free", title: ["256GB"],
    sources: [machines("iphone-17-256gb-mist-blue", "MG6L4X/A"),
      hello("iphone-17", "OLB-MG6L4SA/A"),
      ibox("iphone-17-s8100226804", "8100226804", "^iPhone 17 256GB Mist Blue$"),
      croma("apple-iphone-17-256gb-mist-blue-", "324462", "iPhone 17 \\(256GB, Mist Blue\\)", "MG6L4HN/A")],
  },
  {
    ...iphone17, id: "iphone-17-512", option: "512GB", spec: "512GB, SIM-free", title: ["512GB"],
    sources: [machines("iphone-17-512gb-mist-blue", "MG6T4X/A"),
      hello("iphone-17", "OLB-MG6T4SA/A"),
      ibox("apple-iphone-17-512gb-mist-blue", "8100226809", "^iPhone 17 512GB Mist Blue$"),
      croma("apple-iphone-17-512gb-black-", "324470", "iPhone 17 \\(512GB, Black\\)", "MG6P4HN/A")],
  },
  {
    ...iphone18, id: "iphone-18-pro-256", option: "256GB", spec: "6.3-inch, 256GB, SIM-free", title: ["256GB"],
    sources: [machines("iphone-18-pro-mjrp4x-a", "MJRP4X/A"),
      istudio("iphone-18-pro-mjrp4zp-a", "MJRP4ZP/A"),
      cellphones("iphone-18-pro"),
      hello("iphone-18-pro", "OLB-MJRP4SA/A"),
      ibox("iphone-18-pro-s8100305624", "8100305624", "^iPhone 18 Pro 256GB Black$"),
      jumbo("apple-iphone-18-pro-smartphone-black-256-gb", "IPH18-PRO-256GB-BLK",
        "^Apple iPhone 18 Pro Smartphone, Black, 256 GB$"),
      croma("apple-iphone-18-pro-256gb-black-", "324704", "iPhone 18 Pro \\(256GB, Black\\)", "MJRP4HN/A")],
  },
  {
    ...iphone18, id: "iphone-18-pro-512", option: "512GB", spec: "6.3-inch, 512GB, SIM-free", title: ["512GB"],
    sources: [machines("iphone-18-pro-mjru4x-a", "MJRU4X/A"),
      istudio("iphone-18-pro-mjru4zp-a", "MJRU4ZP/A"),
      cellphones("iphone-18-pro-512gb"),
      hello("iphone-18-pro", "OLB-MJRU4SA/A"),
      ibox("apple-iphone-18-pro-512gb-black", "8100305628", "^iPhone 18 Pro 512GB Black$"),
      jumbo("apple-iphone-18-pro-smartphone-black-512-gb", "IPH18-PRO-512GB-BLK",
        "^Apple iPhone 18 Pro Smartphone, Black, 512 GB$"),
      croma("apple-iphone-18-pro-512gb-black-", "324741", "iPhone 18 Pro \\(512GB, Black\\)", "MJRU4HN/A")],
  },
  {
    ...iphone18, id: "iphone-18-pro-1tb", option: "1TB", spec: "6.3-inch, 1TB, SIM-free", title: ["1TB"],
    sources: [machines("iphone-18-pro-mjry4x-a", "MJRY4X/A"),
      istudio("iphone-18-pro-mjry4zp-a", "MJRY4ZP/A"),
      cellphones("iphone-18-pro-1tb"),
      hello("iphone-18-pro", "OLB-MJRY4SA/A"),
      ibox("apple-iphone-18-pro-1tb-black", "8100305632", "^iPhone 18 Pro 1TB Black$"),
      jumbo("apple-iphone-18-pro-smartphone-black-1-tb", "IPH18-PRO-1TB-BLK",
        "^Apple iPhone 18 Pro Smartphone, Black, 1 TB$")],
  },
  {
    ...ipad, id: "ipad-air-11-m4-128", option: "Wi-Fi 128GB", spec: "Wi-Fi, 128GB", title: ["128GB"],
    sources: [istudio("11-inch-ipad-air-m4-mh304th-a", "MH304TH/A"),
      hello("ipad-air-11-inci-m4", "MH304PA/A"),
      ibox("11-inch-ipad-air-m4-s8100261517", "8100261517", "^11-inch iPad Air Wi-Fi 128GB - Space Gray \\(M4\\)$"),
      jumbo("apple-ipad-air-m4-2026-11-inch-wifi-10180462", "MH304AB/A", "11 Inch WiFi, Space Grey, 128 GB", "MH304AB/A"),
      croma("apple-ipad-air-m4-chip-wi-fi-11-inch-128gb-space-grey-2026-model-", "324295",
        "iPad Air M4 Chip Wi-Fi \\(11 Inch, 128GB", "MH304HN/A")],
  },
  {
    ...ipad, id: "ipad-air-11-m4-256", option: "Wi-Fi 256GB", spec: "Wi-Fi, 256GB", title: ["256GB"],
    sources: [istudio("11-inch-ipad-air-m4-mh354th-a", "MH354TH/A"),
      hello("ipad-air-11-inci-m4", "MH354PA/A"),
      jumbo("apple-ipad-air-m4-2026-11-inch-wifi-space-grey-256-gb", "MH354AB/A", "11 Inch WiFi, Space Grey, 256 GB", "MH354AB/A"),
      // Same model in blue: this is the Croma page we could check.
      croma("apple-ipad-air-m4-chip-wi-fi-11-inch-256gb-blue-2026-model-", "324317",
        "iPad Air M4 Chip Wi-Fi \\(11 Inch, 256GB", "MH364HN/A")],
  },
  {
    ...ipad, id: "ipad-air-11-m4-512", option: "Wi-Fi 512GB", spec: "Wi-Fi, 512GB", title: ["512GB"],
    sources: [istudio("11-inch-ipad-air-m4-mh3a4th-a", "MH3A4TH/A"),
      hello("ipad-air-11-inci-m4", "MH3A4PA/A"),
      ibox("apple-ipad-air-11-inci-m4-wi-fi-512gb-space-grey", "8100261525", "^11-inch iPad Air Wi-Fi 512GB - Space Gray \\(M4\\)$"),
      croma("apple-ipad-air-m4-chip-wi-fi-11-inch-512gb-space-grey-2026-model-", "324236",
        "iPad Air M4.*Wi-Fi \\(11 Inch, 512GB", "MH3A4HN/A")],
  },
  {
    ...ipad, id: "ipad-air-11-m4-1tb", option: "Wi-Fi 1TB", spec: "Wi-Fi, 1TB", title: ["1TB"],
    sources: [istudio("11-inch-ipad-air-m4-mh3g4th-a", "MH3G4TH/A"),
      hello("ipad-air-11-inci-m4", "MH3G4PA/A"),
      ibox("apple-ipad-air-11-inci-m4-wi-fi-1tb-space-grey", "8100261529", "^11-inch iPad Air Wi-Fi 1TB - Space Gray \\(M4\\)$")],
  },
  // DJI. Official store prices come from dji-ranges.mjs, matched by `barcode`. Only other shops are
  // listed here. If a shop's page gives a barcode, it must match too.
  kit("Osmo Pocket 4P", "camera", "Standard Combo, Black", "6937224148321", [
    virgin("1161233", "Pocket 4P Standard Combo$")]),
  kit("Osmo Pocket 4P", "camera", "Vlog Combo, Black", "6937224148307", [
    virgin("1161234", "Pocket 4P Vlog Combo$"),
    cromaKit("dji-osmo-pocket-4p-vlog-combo-4k-and-37mp-240-fps-action-camera-with-3-axis-stabilization-black-",
      "327458", "Osmo Pocket 4P Vlog Combo", "OsmoPkt4PVlogComb")]),
  kit("Osmo Pocket 4", "camera", "Standard Combo", "6937224133099", [
    cellphones("dji-osmo-pocket-4", "Pocket 4 Standard Combo"),
    didongviet("dji-osmo-pocket-4-standard-combo", "GBV-DJI-POC-0192", "Osmo Pocket 4 Standard Combo$"),
    doran("dji-osmo-pocket-4-standard-combo", "^DJI Osmo Pocket 4 Standard Combo$"),
    jib("87141", "1040000192", "DJI OSMO POCKET 4 - STANDARD COMBO$"),
    virgin("1145014", "Pocket 4 Standard Combo"),
    cromaKit("dji-osmo-pocket-4-standard-combo-4k-and-16mp-240-fps-action-camera-with-3-axis-stabilization-rotatable-touchscreen-black-",
      "324068", "Pocket 4 Standard Combo")], "dji-osmo-pocket-4"),
  kit("Osmo Pocket 3", "camera", "Standard", "6941565969873", [
    cellphones("may-quay-chong-rung-dji-osmo-pocket-3-standard-4k", "^DJI Pocket 3 Standard Combo$"),
    cromaKit("dji-osmo-pocket-3-4k-and-9-4mp-120-fps-digital-vlogging-camera-with-three-axis-stabilization-black-",
      "308769", "Osmo Pocket 3 4K", "Osmo Pocket 3")]),
  kit("Osmo Pocket 3", "camera", "Creator Combo", "6941565969903", [
    virgin("372804", "Osmo Pocket 3 .*Creator Combo$"),
    cromaKit("dji-osmo-pocket-3-creator-combo-4k-and-9-4mp-120-fps-digital-vlogging-camera-with-activetrack-6-0-black-",
      "308770", "Osmo Pocket 3 Creator Combo", "Osmo Pocket 3 Creator Combo")]),
  kit("Osmo Action 6", "camera", "Standard Combo", "6937224126060", [
    cellphones("camera-hanh-dong-dji-action-6-standard", "DJI Action 6 Standard$"),
    didongviet("dji-osmo-action-6-standard-combo", "GBV-DJI-ATC-0188", "Osmo Action 6 Standard Combo$"),
    doran("dji-osmo-action-6-standard-combo", "^DJI Osmo Action 6 Standard Combo$"),
    virgin("1121186", "Action 6.*Standard Combo"),
    cromaKit("dji-osmo-action-6-standard-combo-8k-and-38mp-30-fps-waterproof-sports-action-camera-with-variable-aperture-black-",
      "321330", "Action 6 Standard Combo")], "dji-osmo-action-6"),
  kit("Osmo Action 6", "camera", "Adventure Combo", "6937224126107", [
    cromaKit("dji-osmo-action-6-adventure-combo-8k-and-38mp-30-fps-waterproof-sports-action-camera-with-variable-aperture-black-",
      "321331", "Action 6 Adventure Combo", "6937224126107")]),
  kit("Osmo Action 5 Pro", "camera", "Standard Combo", "6941565981066", [
    cellphones("camera-hanh-dong-dji-action-5-pro-standard", "Action 5 Pro Standard$"),
    virgin("1021148", "Action 5 Pro.*Standard Combo$"),
    cromaKit("dji-osmo-action-5-pro-4k-and-40mp-120-fps-waterproof-action-camera-with-cmos-sensor-black-",
      "311060", "Action 5 Pro 4K", "Osmo Action 5 Pro")]),
  kit("Osmo Action 5 Pro", "camera", "Adventure Combo", "6941565981059", [
    virgin("1021149", "Action 5 Pro.*Adventure Combo$"),
    cromaKit("dji-osmo-action-5-pro-adventure-combo-4k-and-40mp-120-fps-sports-action-camera-with-cmos-sensor-black-",
      "311061", "Action 5 Pro Adventure Combo", "AE164")]),
  kit("Osmo Action 4", "camera", "Standard Combo", "6941565965073", [
    cromaKit("dji-osmo-action-4-standard-combo-4k-and-10mp-240-fps-waterproof-action-camera-with-eis-stabilisation-black-",
      "301997", "Action 4 Standard Combo", "Action4")]),
  kit("Osmo Action 4", "camera", "Adventure Combo", "6941565965080", [
    cromaKit("dji-osmo-action-4-adventure-combo-4k-and-10mp-120-fps-waterproof-sports-action-camera-with-cmos-sensor-black-",
      "311059", "Action 4 Adventure Combo", "Action4AdvenCombo")]),
  kit("Osmo 360 II", "camera", "Standard Combo", "6937224148376", [
    virgin("1161847", "Osmo 360 II Standard Combo$"),
    doran("dji-osmo-360-ii-standard-combo", "^DJI Osmo 360 II Standard Combo$")]),
  kit("Osmo 360 II", "camera", "Adventure Combo", "6937224148741", [
    virgin("1161848", "Osmo 360 II Adventure Combo$")]),
  kit("Osmo 360", "camera", "Standard Combo", "6937224110502", [
    virgin("1052722", "Osmo 360 Action Camera - Standard Combo$"),
    cromaKit("dji-osmo-360-8k-and-120mp-30-fps-waterproof-360-degree-action-camera-with-magnetic-quick-release-black-",
      "317812", "Osmo 360 8K", "DJI360STANDARD")]),
  kit("Osmo 360", "camera", "Adventure Combo", "6937224110519", [
    doran("dji-osmo-360-adventure-combo", "^DJI Osmo 360 Adventure Combo$"),
    cromaKit("dji-osmo-360-adventure-combo-8k-and-120mp-30-fps-waterproof-360-degree-action-camera-with-magnetic-quick-release-black-",
      "317813", "Osmo 360 Adventure Combo", "DJI360ADVENTURE")]),
  kit("Osmo Nano", "camera", "Standard Combo (64GB)", "6937224115446", [
    { ...cellphones("dji-osmo-nano-64gb", "Osmo Nano 4K 64GB"), sku: "camera-hanh-dong-dji-osmo-action-mini-nano-4k-standard" },
    virgin("1105387", "Osmo Nano.*64GB$"),
    cromaKit("dji-osmo-nano-standard-combo-4k-and-35mp-240-fps-waterproof-action-camera-with-143-degree-wide-fov-black-",
      "322004", "Osmo Nano Standard Combo", "DJIOsmoNano64GB")]),
  kit("Osmo Nano", "camera", "Standard Combo (128GB)", "6937224115453", [
    cellphones("dji-osmo-nano-128gb", "Osmo Nano 4K 128GB"),
    virgin("1105388", "Osmo Nano.*128GB$"),
    cromaKit("dji-osmo-nano-standard-combo-4k-and-35mp-240-fps-waterproof-action-camera-with-143-degree-wide-fov-black-",
      "322003", "Osmo Nano Standard Combo", "DJIOsmoNano128GB")]),
  kit("DJI Mic Mini 2", "audio", "2 TX + 1 RX + Charging Case", "6937224139749", [
    // Not Doran: its Mic Mini 2 page has the older Mic Mini's barcode.
    jib("84804", "1135000210", "DJI MIC MINI 2 - 2TX \\+ 1RX \\+ CHARGING CASE")], "dji-mic-mini-2"),
  kit("DJI Air 3S", "drone", "Standard (DJI RC-N3)", "6941565989949", [
    jib("71287", "SYN0232410150957", "DJI AIR 3S \\(DJI RC-N3\\)$")], "dji-air-3s"),
  kit("DJI Mini 5 Pro", "drone", "Standard", "6941565996091", [virgin("1104917", "Mini 5 Pro \\(DJI RC-N3\\)$")]),
  kit("DJI Mini 5 Pro", "drone", "Fly More Combo Plus (DJI RC 2)", "6937224123205", [
    doran("dji-mini-5-pro-fly-more-combo-plus-rc2", "^DJI Mini 5 Pro Fly More Combo Plus \\(RC2\\)$")]),
  kit("DJI Mavic 4 Pro", "drone", "Standard", "6937224109933", [
    virgin("1048284", "^DJI Mavic 4 Pro Drone With DJI RC2 Remote Controller$")]),
  kit("DJI Avata 360", "drone", "Standard (DJI RC 2)", "6937224137615", [virgin("1144859", "^DJI Avata 360 Drone - DJI RC 2$")]),
  kit("DJI Flip", "drone", "Standard", "6941565992543", [doran("dji-flip", "^DJI Flip$")]),
  kit("DJI Flip", "drone", "Standard (DJI RC 2)", "6941565994004", [doran("dji-flip-dji-rc-2", "^DJI Flip \\(DJI RC 2\\)$")]),
  kit("DJI Flip", "drone", "Fly More Combo (DJI RC 2)", "6941565992536", [
    doran("dji-flip-fly-more-combo-dji-rc-2", "^DJI Flip Fly More Combo \\(DJI RC 2\\)$")]),
  kit("DJI Neo 2", "drone", "Motion Fly More Combo", "6937224131729", [
    doran("dji-neo-2-motion-fly-more-combo", "^DJI Neo 2 Motion Fly More Combo$")]),
  kit("DJI Neo", "drone", "Fly More Combo", "6941565988294", [
    doran("drone-dji-neo-fly-more-combo", "^DJI Neo Fly More Combo$")]),
  kit("DJI Neo", "drone", "Motion Fly More Combo", "6941565982001", [
    doran("drone-dji-neo-motion-fly-more-combo", "^DJI Neo Motion Fly More Combo$")]),
];

// Vietnam sells these only built to order, and Apple's code doesn't lead to their page.
const vnAir = (size) => ({
  page: `buy-mac/macbook-air/${size}-inch-ánh-sao-m5-chip-cpu-10-lõi-gpu-10-lõi-24gb-bộ-nhớ-512gb-dung-lượng-lưu-trữ`,
  pageTitle: ["MacBookAir", `${size}inch`, "M5", "CPU10", "GPU10"],
});
const VN_CUSTOM = { "macbook-air-13-inch-m5-24gb-512gb": vnAir(13), "macbook-air-15-inch-m5-24gb-512gb": vnAir(15) };

// The other standard Macs, found by find-macs.mjs. Skip a Mac that is already listed above.
const macs = JSON.parse(readFileSync(new URL("./apple-macs.json", import.meta.url), "utf8"))
  .filter((m) => !listed.some((p) => p.name === m.name && p.spec === m.spec))
  .map(({ base, ...m }) => ({ ...m, brand: "Apple", sources: mac(base).map((source) =>
    (source.country === "vn" && VN_CUSTOM[m.id] ? { ...source, ...VN_CUSTOM[m.id] } : source)) }));

export const products = [...listed, ...macs];
