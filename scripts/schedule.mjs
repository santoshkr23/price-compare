// Runs the price updater on a schedule. Used by the updater container: node scripts/schedule.mjs
// UPDATE_HOURS sets the hours between runs (default 24). If the saved prices are already older than
// that when the container starts, it updates straight away.
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const HOURS = Number(process.env.UPDATE_HOURS) || 24;
if (HOURS < 6) throw new Error("UPDATE_HOURS must be at least 6, so shops aren't asked too often.");
const PRICES = fileURLToPath(new URL("../public/data/prices.json", import.meta.url));
const UPDATER = fileURLToPath(new URL("./update-prices.mjs", import.meta.url));
const HOUR = 3600e3;
const log = (text) => console.log(`[${new Date().toISOString()}] ${text}`);

async function lastUpdate() {
  try {
    return Date.parse(JSON.parse(await readFile(PRICES, "utf8")).generatedAt) || 0;
  } catch {
    return 0; // no prices yet
  }
}

function runUpdate() {
  return new Promise((resolve) => {
    log("Updating prices.");
    // The updater only replaces prices.json when it finishes, so the site never sees half a file.
    const child = spawn(process.execPath, [UPDATER], { stdio: "inherit" });
    child.on("exit", (code) => resolve(code === 0));
    child.on("error", (error) => { log(`Could not start the updater: ${error.message}`); resolve(false); });
  });
}

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopping = true; process.exit(0); });

// Waits at most an hour at a time: very long timers don't work in Node, and this keeps checking
// the date of the saved prices.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, HOUR)));

let retryAfter = 0;
while (!stopping) {
  const due = Math.max(await lastUpdate() + HOURS * HOUR, retryAfter);
  if (due > Date.now()) {
    if (due - Date.now() > HOUR - 1000) log(`Next update in ${((due - Date.now()) / HOUR).toFixed(1)} hours.`);
    await sleep(due - Date.now());
    continue;
  }
  const ok = await runUpdate();
  log(ok ? "Prices updated." : "The update failed. The last prices are kept. Trying again in 6 hours.");
  retryAfter = ok ? 0 : Date.now() + 6 * HOUR;
}
