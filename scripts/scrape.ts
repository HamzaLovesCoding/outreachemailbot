/**
 * Find sponsor leads: businesses in a Bay Area region from OpenStreetMap
 * (free public Overpass API, no key), then the public email on each one's
 * website (homepage, then a contact/about page). New leads go into the
 * contact CSV as not_sent, using the same no-duplicate-company rule as the
 * import script.
 *
 *   npm run scrape -- --area sf --limit 300
 *   npm run scrape -- --area southbay --limit 1000 --dry
 *
 * Areas: sf, peninsula, southbay, eastbay, bay (all of them).
 * Sites already checked are remembered in data/.scrape-cache.json, so re-runs
 * move on to new businesses instead of re-crawling.
 */
import fs from "node:fs";
import { CONTACTS_CSV_PATH } from "../src/config.js";
import {
  companyDomain,
  loadContacts,
  mergeContacts,
  saveContacts,
} from "../src/contacts.js";
import { AREAS, Business, fetchBusinesses, hostOf } from "../src/osm.js";
import { areaRank, fitRank } from "../src/places.js";
import { pushContacts } from "../src/sheet.js";
import { allowedByRobots, getText, pickEmail } from "../src/web.js";

const CACHE_PATH = "data/.scrape-cache.json";
const CONCURRENCY = 6;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const area = arg("area", "sf");
const limit = Number(arg("limit", "200"));
const dry = process.argv.includes("--dry");
if (!AREAS[area]) {
  console.error(`Unknown --area "${area}". Use one of: ${Object.keys(AREAS).join(", ")}`);
  process.exit(1);
}

const CONTACT_LINK = /href=["']([^"'#]*(?:contact|about|connect|reach)[^"'#]*)["']/i;

async function findEmailOnSite(website: string): Promise<string> {
  const start = /^https?:\/\//i.test(website) ? website : `https://${website}`;
  let origin: string;
  try {
    origin = new URL(start).origin;
  } catch {
    return "";
  }
  const host = hostOf(start);
  if (!(await allowedByRobots(origin, "/"))) return "";

  const home = await getText(start);
  if (!home) return "";
  const fromHome = pickEmail(home, host);
  if (fromHome) return fromHome;

  const link = home.match(CONTACT_LINK)?.[1];
  const candidates = [link ? new URL(link, start).href : "", `${origin}/contact`, `${origin}/contact-us`];
  for (const url of [...new Set(candidates.filter(Boolean))].slice(0, 2)) {
    if (hostOf(url) !== host) continue;
    if (!(await allowedByRobots(origin, new URL(url).pathname))) continue;
    const page = await getText(url);
    const email = page ? pickEmail(page, host) : "";
    if (email) return email;
  }
  return "";
}

function loadCache(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  const contacts = loadContacts(CONTACTS_CSV_PATH);
  const knownDomains = new Set(contacts.map((c) => companyDomain(c.email)).filter(Boolean));
  const cache = loadCache(); // site host -> email found ("" = none)

  console.log(`Querying OpenStreetMap for businesses in "${area}"...`);
  const all = await fetchBusinesses(AREAS[area]);

  // One row per website host; drop sites we already have or already checked.
  const byHost = new Map<string, Business>();
  const direct: Business[] = [];
  for (const b of all) {
    if (b.email) direct.push(b);
    const host = hostOf(b.website);
    if (!host || knownDomains.has(host) || host in cache || byHost.has(host)) continue;
    if (!b.email) byHost.set(host, b);
  }
  console.log(
    `${all.length} businesses found: ${direct.length} list an email, ` +
      `${byHost.size} new websites to check (${Object.keys(cache).length} checked on earlier runs).`,
  );

  const lead = (b: Business, email: string) => ({
    name: b.name, email, area: b.area, city: b.city, type: b.type, sponsorFit: b.sponsorFit, ask: b.ask,
  });
  const leads = direct.map((b) => lead(b, b.email));
  // Crawl San Francisco sites first, and likely sponsors first within an area.
  const queue = [...byHost.entries()].sort(
    ([, a], [, b]) => areaRank(a.area) - areaRank(b.area) || fitRank(a.sponsorFit) - fitRank(b.sponsorFit),
  );
  let checked = 0;

  // Stop crawling once we have enough leads that are new to the list.
  const enough = () => mergeContacts([...contacts.map((c) => ({ ...c }))], leads).added.length >= limit;

  async function worker(): Promise<void> {
    while (queue.length && !enough()) {
      const [host, b] = queue.shift()!;
      const email = await findEmailOnSite(b.website);
      cache[host] = email;
      checked++;
      if (email) leads.push(lead(b, email));
      if (checked % 25 === 0) {
        console.log(`  checked ${checked} sites, ${leads.length} candidate emails so far`);
        if (!dry) fs.writeFileSync(CACHE_PATH, JSON.stringify(cache));
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const result = mergeContacts(contacts, leads.slice());
  // Respect --limit: keep only the first `limit` new rows.
  const extra = result.added.slice(limit);
  for (const c of extra) contacts.splice(contacts.indexOf(c), 1);
  const added = result.added.length - extra.length;

  if (!dry) {
    saveContacts(CONTACTS_CSV_PATH, contacts);
    fs.writeFileSync(CACHE_PATH, JSON.stringify(cache));
    if (await pushContacts(contacts)) console.log("Google Sheet updated.");
  }
  console.log(
    `${dry ? "[dry] " : ""}Checked ${checked} websites. Added ${added} new lead(s), ` +
      `skipped ${result.skippedDuplicate} duplicate(s) and ${result.skippedInvalid} invalid. ` +
      `${CONTACTS_CSV_PATH} now has ${contacts.length} contact(s).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
