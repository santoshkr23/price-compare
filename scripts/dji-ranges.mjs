// DJI drones and cameras. Every combo has an international barcode (EAN), and that barcode is what
// matches the same combo between DJI's stores. The English combo names come from DJI Malaysia, or
// DJI Thailand when Malaysia doesn't sell the combo.
// To add a product, add its page name (handle) here. It is the last part of its DJI store address.
export const DJI_FAMILIES = [
  { handle: "dji-lito-x1", name: "DJI Lito X1", category: "drone" },
  { handle: "dji-lito-1", name: "DJI Lito 1", category: "drone" },
  { handle: "dji-avata-360", name: "DJI Avata 360", category: "drone" },
  { handle: "dji-mini-5-pro", name: "DJI Mini 5 Pro", category: "drone" },
  { handle: "dji-neo-2", name: "DJI Neo 2", category: "drone" },
  { handle: "dji-mavic-4-pro", name: "DJI Mavic 4 Pro", category: "drone" },
  { handle: "dji-air-3s", name: "DJI Air 3S", category: "drone" },
  { handle: "dji-flip", name: "DJI Flip", category: "drone" },
  { handle: "dji-neo", name: "DJI Neo", category: "drone" },
  { handle: "dji-avata-2", name: "DJI Avata 2", category: "drone" },
  { handle: "dji-mini-4-pro", name: "DJI Mini 4 Pro", category: "drone" },
  { handle: "dji-mini-4k", name: "DJI Mini 4K", category: "drone" },
  { handle: "dji-mini-3", name: "DJI Mini 3", category: "drone" },
  { handle: "osmo-pocket-4p", name: "Osmo Pocket 4P", category: "camera" },
  { handle: "osmo-pocket-4", name: "Osmo Pocket 4", category: "camera" },
  { handle: "osmo-pocket-3", name: "Osmo Pocket 3", category: "camera" },
  { handle: "osmo-action-6", name: "Osmo Action 6", category: "camera" },
  { handle: "osmo-action-5-pro", name: "Osmo Action 5 Pro", category: "camera" },
  { handle: "osmo-action-4", name: "Osmo Action 4", category: "camera" },
  { handle: "osmo-360-2", name: "Osmo 360 II", category: "camera" },
  { handle: "osmo-360", name: "Osmo 360", category: "camera" },
  { handle: "osmo-nano", name: "Osmo Nano", category: "camera" },
  { handle: "dji-mic-mini-2", name: "DJI Mic Mini 2", category: "audio" },
];

// Combos that both Japan and China sell, but Malaysia and Thailand don't.
export const DJI_EXTRAS = [
  { handle: "dji-avata-360", ean: "6937224137516", option: "Drone Only" },
  { handle: "osmo-nano", ean: "6937224157705", option: "On-the-Go Combo (128GB)" },
  { handle: "osmo-360-2", ean: "6937224157729", option: "Get Set Combo" },
];

// The Avata 360 has a different barcode in Japan and China for the same named combo. Only add a
// pair here after checking both pages. The site warns that regional drone versions can differ.
export const DJI_ALIASES = {
  6937224137615: "6937224137530", // DJI RC 2
  6937224137622: "6937224137462", // Fly More Combo (DJI RC 2)
  6937224137639: "6937224137486", // Motion Fly More Combo
};

export const DJI_SHOPS = {
  my: { store: "DJI Store Malaysia", base: "https://djistore-malaysia.com" },
  th: { store: "DJI Store Thailand", base: "https://djistore-thailand.com" },
};

// "DJI Air 3S Fly More Combo (DJI RC 2)" becomes "Fly More Combo (DJI RC 2)".
export function comboName(family, title) {
  let text = title.replace(/\s*\/\s*No Add-On$/i, "").replace(/\(GL\)/g, "").replace(/DJl/g, "DJI")
    .replace(/RC2\b/g, "RC 2").replace(/4 K\b/g, "4K").replace(/Fly more/g, "Fly More")
    .replace(/(\S)\(/g, "$1 (").replace(/(\d+) GB\b/g, "$1GB").replace(/\s+/g, " ").trim();
  // Malaysia puts the color first and Thailand puts it last.
  let color = "";
  text = text.replace(/^(Black|White|Pearl White) \/ /, (_, c) => { color = c; return ""; })
    .replace(/ (Black|White)$/, (_, c) => { color = color || c; return ""; });
  if (color === "White") color = "Pearl White";
  const core = family.replace(/^DJI /, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  text = text.replace(new RegExp(`^(DJI )?${core}(?![A-Za-z0-9])`, "i"), "").trim();
  if (text === "" || text === "Default Title") text = "Standard";
  if (/^\(.*\)$/.test(text)) {
    text = /^\((?:DJI )?RC/.test(text) ? `Standard ${text}` : text.slice(1, -1);
  }
  return color ? `${text}, ${color}` : text;
}

// DJI Malaysia and Thailand list every product in one file. Returns a Map: barcode -> combo.
export function parseDjiShop(products) {
  const found = new Map();
  for (const product of products) {
    for (const variant of product.variants) {
      const ean = String(variant.sku ?? "").split("_")[0];
      if (/^69\d{11}$/.test(ean) && !found.has(ean)) {
        found.set(ean, { handle: product.handle, title: variant.title === "Default Title" ? product.title : variant.title,
          price: Number(variant.price), inStock: variant.available === true, variantId: variant.id });
      }
    }
  }
  return found;
}

// DJI Japan and China keep every combo of a product in the page data. Returns a Map by barcode.
export function parseDjiStore(html, objectAt) {
  const found = new Map();
  for (const match of html.matchAll(/\{"id":\d+,"slug":"[a-z0-9-]+","ean":"\d{13}"/g)) {
    let item;
    try { item = objectAt(html, match.index); } catch { continue; }
    if (!(item.price > 0)) continue; // a price of 0 means it isn't for sale
    const canBuy = item.actions?.buyNow === true || item.actions?.addToCart === true;
    found.set(item.ean, { slug: item.slug, price: item.price, inStock: item.presale ? null : canBuy });
  }
  return found;
}
