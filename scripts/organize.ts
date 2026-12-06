/**
 * Fill in area, city, type, sponsorFit and ask for contacts that don't have them yet
 * (matched back to OpenStreetMap by email or website), then sort the list:
 * San Francisco first, then Peninsula, East Bay, South Bay, North Bay, with
 * the most likely sponsors at the top of each area.
 *
 *   npm run organize
 *   npm run organize -- --refresh   (recompute details for every contact)
 *   npm run organize -- --dry
 */
import fs from "node:fs";
import { CONTACTS_CSV_PATH } from "../src/config.js";
import { companyDomain, loadContacts, normalizeEmail, saveContacts } from "../src/contacts.js";
import { AREAS, Business, fetchBusinesses, hostOf } from "../src/osm.js";
import { areaRank, fitRank } from "../src/places.js";
import { pushContacts } from "../src/sheet.js";

const CACHE_PATH = "data/.scrape-cache.json";
const dry = process.argv.includes("--dry");
const refresh = process.argv.includes("--refresh");

async function main(): Promise<void> {
  const contacts = loadContacts(CONTACTS_CSV_PATH);
  console.log("Querying OpenStreetMap for the whole Bay Area...");
  const all = await fetchBusinesses(AREAS.bay);

  const byEmail = new Map<string, Business>();
  const byHost = new Map<string, Business>();
  for (const b of all) {
    if (b.email) byEmail.set(normalizeEmail(b.email), b);
    const host = hostOf(b.website);
    if (host && !byHost.has(host)) byHost.set(host, b);
  }
  // The scraper remembers which website each found email came from.
  let cache: Record<string, string> = {};
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  } catch {}
  const hostForEmail = new Map(Object.entries(cache).filter(([, e]) => e).map(([h, e]) => [normalizeEmail(e), h]));

  let filled = 0;
  let unmatched = 0;
  for (const c of contacts) {
    if (c.area && !refresh) continue;
    const email = normalizeEmail(c.email);
    const host = hostForEmail.get(email) ?? companyDomain(email);
    const b = byEmail.get(email) ?? (host ? byHost.get(host) : undefined);
    if (!b) {
      unmatched++;
      continue;
    }
    Object.assign(c, { area: b.area, city: b.city, type: b.type, sponsorFit: b.sponsorFit, ask: b.ask });
    filled++;
  }

  contacts.sort(
    (a, b) =>
      areaRank(a.area) - areaRank(b.area) ||
      fitRank(a.sponsorFit) - fitRank(b.sponsorFit) ||
      a.name.localeCompare(b.name),
  );

  const count = (key: "area" | "sponsorFit" | "ask") =>
    Object.entries(
      contacts.reduce<Record<string, number>>((acc, c) => {
        const k = c[key] || "(unknown)";
        acc[k] = (acc[k] ?? 0) + 1;
        return acc;
      }, {}),
    )
      .map(([k, n]) => `${k} ${n}`)
      .join(", ");

  if (!dry) {
    saveContacts(CONTACTS_CSV_PATH, contacts);
    if (await pushContacts(contacts)) console.log("Google Sheet updated.");
  }
  console.log(`${dry ? "[dry] " : ""}Filled details for ${filled} contact(s), ${unmatched} not found on the map.`);
  console.log(`By area: ${count("area")}`);
  console.log(`Sponsor fit: ${count("sponsorFit")}`);
  console.log(`Ask: ${count("ask")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
