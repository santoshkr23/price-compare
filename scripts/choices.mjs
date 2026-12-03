// Splits each version of a product into labeled choices, like { Storage: "256GB", Connection: "Wi-Fi" }.
const part = (text, pattern) => text.match(pattern)?.[1];
const clean = (choices) => Object.fromEntries(Object.entries(choices).filter(([, value]) => value));

function read({ brand, category, option = "", spec = "" }) {
  if (brand === "DJI") {
    const color = part(option, /, (Black|Pearl White)$/);
    const storage = part(option, /\b(\d+GB)\b/);
    const controller = part(option, /\(((?:DJI )?(?:RC[^)]*|Goggles[^)]*))\)/);
    return clean({ Combo: option, Controller: controller, Storage: storage, Color: color });
  }
  if (category === "phone" || category === "headset") return clean({ Storage: option });
  if (category === "tablet") {
    return clean({ Storage: part(option, /(\d+(?:GB|TB))/), Connection: part(option, /^(Wi-Fi(?: \+ Cellular)?)/),
      "Screen glass": /glass/.test(option) ? (/nano/i.test(option) ? "Nano-texture" : "Standard") : null });
  }
  if (category === "laptop" || category === "desktop") {
    const sizes = spec.match(/\b\d+(?:GB|TB)\b/g) ?? [];
    return clean({ Processor: part(spec, /(\d+-core CPU, \d+-core GPU)/), Memory: sizes.length > 1 ? sizes[0] : null,
      Storage: sizes.at(-1), "Screen glass": /nano-texture/.test(spec) ? "Nano-texture" : "Standard" });
  }
  if (category === "watch") {
    const material = part(option, /^\d+mm (\w+)/);
    return clean({ "Case size": part(option, /^(\d+mm)/), Material: material && material[0].toUpperCase() + material.slice(1),
      Connection: part(option, /, (GPS.*)$/) });
  }
  if (category === "display") {
    const [glass, ...stand] = option.split(", ");
    return clean({ "Screen glass": glass.replace(/ glass$/i, ""), Stand: stand.join(", ") });
  }
  return {};
}

// In DJI names, a detail becomes its own choice only if every combo has it. Otherwise it stays in
// the combo name, so a choice is never missing for some combos.
function splitDji(versions) {
  const shared = ["Controller", "Storage", "Color"].filter((key) => versions.every((v) => v[key]));
  return versions.map((version) => {
    let combo = version.Combo;
    for (const key of shared) {
      const value = version[key].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      combo = combo.replace(new RegExp(`\\s*\\(${value}\\)|, ${value}$|${value}\\s*`), "");
    }
    return clean({ Combo: combo.trim() || "Standard", ...Object.fromEntries(shared.map((key) => [key, version[key]])) });
  });
}

// Returns a Map: product id -> choices. Two versions in one family never have the same choices.
export function familyChoices(products) {
  const families = Map.groupBy(products, (p) => p.family ?? p.id);
  const result = new Map();
  for (const family of families.values()) {
    let choices = family.map(read);
    if (family[0].brand === "DJI") choices = splitDji(choices);
    const keys = new Set(choices.flatMap(Object.keys));
    const complete = choices.every((c) => [...keys].every((key) => c[key]));
    const unique = new Set(choices.map((c) => JSON.stringify(c))).size === family.length;
    if (family.length > 1 && (!complete || !unique)) choices = family.map((p) => ({ Version: p.option }));
    family.forEach((p, i) => result.set(p.id, choices[i]));
  }
  return result;
}
