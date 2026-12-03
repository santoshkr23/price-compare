// Pure price maths, shared by the website and the tests.
// Duty-free allowance for each home country. See README for the sources and limits.
export const HOMES = {
  in: { currency: "INR", allowance: 75000 },
  us: { currency: "USD", allowance: 800 },
};
export const FRESH_HOURS = 72;

// `rates` says how much of each currency equals 1 INR.
export function convert(amount, from, to, rates) {
  if (!Number.isFinite(amount) || !(rates[from] > 0) || !(rates[to] > 0)) return null;
  return (amount / rates[from]) * rates[to];
}

export function isFresh(offer, now = Date.now()) {
  const age = now - Date.parse(offer.checkedAt);
  return Number.isFinite(age) && age > -3600e3 && age <= FRESH_HOURS * 3600e3;
}

// Old or out-of-stock prices are shown, but they can never be "cheapest".
export const isComparable = (offer, now) => isFresh(offer, now) && offer.inStock !== false;

export function cheapest(offers, rates, now) {
  return offers
    .filter((offer) => isComparable(offer, now))
    .map((offer) => ({ offer, inr: convert(offer.price, offer.currency, "INR", rates) }))
    .filter((x) => x.inr !== null)
    .sort((a, b) => a.inr - b.inr)[0] ?? null;
}

// A first guess from the browser's time zone and language only. Visitors can change it.
const US_ZONES = /^(US\/.+|Pacific\/Honolulu|America\/(New_York|Detroit|Chicago|Menominee|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Indianapolis|Fort_Wayne|Louisville|(Indiana|Kentucky|North_Dakota)\/.+))$/;
export function guessHome(timeZone = "", language = "") {
  if (["Asia/Kolkata", "Asia/Calcutta"].includes(timeZone)) return "in";
  // Some computers in Canada report a US time zone.
  if (US_ZONES.test(timeZone) && !/-CA$/i.test(language)) return "us";
  return "none";
}

// India bans importing fully built foreign drones. For the US, no DJI model has been checked
// against FCC rules yet. Never show a saving or recommend a shop for these.
export function isRestricted(home, { category, brand }) {
  return (home === "in" && category === "drone") || (home === "us" && brand === "DJI");
}

// Prices are in INR. otherCosts is in the home currency. null means "not known", so duty and
// US sales tax are never guessed.
export function homeSaving({
  home, category, brand, foreignInr, homeInr, rates, cardFee = 0, dutyRate = null, otherCosts = 0, salesTax = null,
}) {
  if (isRestricted(home, { category, brand })) return { status: "restricted" };
  if (!(foreignInr > 0) || !(homeInr > 0)) return { status: "no-price" };
  const { currency, allowance } = HOMES[home];
  const fee = (foreignInr * cardFee) / 100;
  const laptopFree = home === "in" && category === "laptop"; // India only
  const excess = laptopFree ? 0 : Math.max(0, foreignInr - convert(allowance, currency, "INR", rates));
  const dutyUnknown = excess > 0 && dutyRate === null;
  const duty = dutyRate === null ? 0 : (excess * dutyRate) / 100;
  const total = foreignInr + fee + duty + convert(otherCosts, currency, "INR", rates);
  // US prices are shown without sales tax. Indian prices already include GST.
  const taxUnknown = home === "us" && salesTax === null;
  const homeTotal = home === "us" ? homeInr * (1 + (salesTax ?? 0) / 100) : homeInr;
  return { status: "ok", total, homeTotal, fee, duty, excess, dutyUnknown, taxUnknown, saving: homeTotal - total };
}

// Finds the version to show when a visitor changes one choice. It keeps as many of their other
// choices as possible, and earlier choices matter most.
export function pickVersion(versions, current, key, value) {
  const keys = Object.keys(current.choices ?? {}).filter((k) => k !== key);
  const score = (version) => keys.reduce((total, k, i) =>
    total + (version.choices[k] === current.choices[k] ? 2 ** (keys.length - i) : 0), 0);
  return versions.filter((v) => v.choices?.[key] === value).sort((a, b) => score(b) - score(a))[0] ?? current;
}
