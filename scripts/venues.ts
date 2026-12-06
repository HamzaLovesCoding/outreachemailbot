/**
 * Find places that could actually host GrandHacks (200+ students overnight):
 * event venues, conference centers, coworking spaces, universities, big
 * hotels, community centers, libraries, museums. Each website is read
 * (homepage plus its event / rental / capacity pages) for real evidence, and
 * only places that score well are kept.
 *
 *   npm run venues -- --area sf
 *   npm run venues -- --area bay
 *   npm run venues -- --area sf --rescore   (re-read every site)
 *
 * Results go to data/venues.csv and the sheet's "Venues" tab, NOT the
 * sponsor contact list: a venue ask is a different email, sent by a person.
 */
import fs from "node:fs";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { CONTACTS_CSV_PATH } from "../src/config.js";
import { companyDomain, loadContacts, normalizeEmail } from "../src/contacts.js";
import { AREAS, Business, fetchVenues, hostOf } from "../src/osm.js";
import { areaRank } from "../src/places.js";
import { pushTab } from "../src/sheet.js";
import { scoreVenue, tierOf, visibleText } from "../src/venues.js";
import { allowedByRobots, getText, pickEmail } from "../src/web.js";

const VENUES_CSV = process.env.VENUES_CSV_PATH ?? "data/venues.csv";
const CACHE_PATH = "data/.venue-cache.json";
const CONCURRENCY = 8;
const MAX_PAGES = 5;

const COLUMNS = [
  "name", "email", "phone", "website", "area", "city", "type",
  "capacity", "sqft", "score", "tier", "evidence", "evidencePage", "inSponsorList",
] as const;
type VenueRow = Record<(typeof COLUMNS)[number], string>;

interface SiteResult {
  email: string;
  capacity: number;
  sqft: number;
  signals: string[];
  score: number;
  page: string;
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const area = arg("area", "sf");
const rescore = process.argv.includes("--rescore");
if (!AREAS[area]) {
  console.error(`Unknown --area "${area}". Use one of: ${Object.keys(AREAS).join(", ")}`);
  process.exit(1);
}

// Pages likely to describe the space and who to email about booking it.
const VENUE_LINK = /href=["']([^"'#]*(?:event|venue|rent|private|meeting|space|capacit|book|host|facilit|conference|banquet|group|contact)[^"'#]*)["']/gi;
const BOOKING_LOCAL = /^(events?|sales|bookings?|venue|rentals?|meetings?|groups?|catering|reservations?|info|hello|contact)/i;

async function readSite(b: Business): Promise<SiteResult | null> {
  const start = /^https?:\/\//i.test(b.website) ? b.website : `https://${b.website}`;
  let origin: string;
  try {
    origin = new URL(start).origin;
  } catch {
    return null;
  }
  const host = hostOf(start);
  if (!(await allowedByRobots(origin, "/"))) return null;
  const home = await getText(start);
  if (!home) return null;

  const links = [...home.matchAll(VENUE_LINK)]
    .map((m) => {
      try {
        return new URL(m[1], start).href.split("#")[0];
      } catch {
        return "";
      }
    })
    .filter((u) => u && hostOf(u) === host && !/\.(pdf|jpe?g|png)$/i.test(u));
  // Event/rental pages before plain contact pages.
  const ordered = [...new Set(links)].sort((a, c) => Number(/contact/i.test(a)) - Number(/contact/i.test(c)));

  const pages: { url: string; html: string }[] = [{ url: start, html: home }];
  for (const url of ordered.slice(0, MAX_PAGES - 1)) {
    if (!(await allowedByRobots(origin, new URL(url).pathname))) continue;
    const html = await getText(url);
    if (html) pages.push({ url, html });
  }

  const text = pages.map((p) => visibleText(p.html)).join(" ");
  const ev = scoreVenue(text, b.venueType, b.capacity);
  // The page with the most evidence, so a teammate can check it quickly.
  const best = pages
    .map((p) => ({ url: p.url, s: scoreVenue(visibleText(p.html), b.venueType, 0).signals.length }))
    .sort((x, y) => y.s - x.s)[0];
  // Skip inboxes that never handle space requests.
  const strip = (html: string) => html.replace(/(parents|admissions?|alumni|careers|jobs|hr|press|media|donate|giving)@[^\s"'<>]+/gi, "");
  let email = b.email;
  for (const p of pages) {
    if (email) break;
    email = pickEmail(strip(p.html), host, BOOKING_LOCAL);
  }
  return { email: normalizeEmail(email), ...ev, page: best?.url ?? start };
}

function loadJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function loadVenueRows(): VenueRow[] {
  if (!fs.existsSync(VENUES_CSV)) return [];
  return parse(fs.readFileSync(VENUES_CSV, "utf8"), { columns: true, skip_empty_lines: true }) as VenueRow[];
}

async function main(): Promise<void> {
  const cache = loadJson<Record<string, SiteResult | null>>(CACHE_PATH, {});
  const sponsorEmails = new Set(loadContacts(CONTACTS_CSV_PATH).map((c) => normalizeEmail(c.email)));
  const sponsorDomains = new Set([...sponsorEmails].map(companyDomain).filter(Boolean));

  console.log(`Querying OpenStreetMap for possible venues in "${area}"...`);
  const all = await fetchVenues(AREAS[area]);
  const byHost = new Map<string, Business>();
  for (const b of all) {
    const host = hostOf(b.website);
    if (host && !byHost.has(host)) byHost.set(host, b);
  }
  const todo = [...byHost.entries()].filter(([h]) => rescore || !(h in cache));
  console.log(`${byHost.size} places with a website, ${todo.length} to read (${byHost.size - todo.length} cached).`);

  let done = 0;
  const queue = [...todo];
  async function worker(): Promise<void> {
    while (queue.length) {
      const [host, b] = queue.shift()!;
      cache[host] = await readSite(b);
      if (++done % 25 === 0) {
        console.log(`  read ${done}/${todo.length} sites`);
        fs.writeFileSync(CACHE_PATH, JSON.stringify(cache));
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache));

  // Keep rows from other areas; replace this area's rows with fresh results.
  const rows = new Map<string, VenueRow>(loadVenueRows().map((r) => [hostOf(r.website), r]));
  let kept = 0;
  for (const [host, b] of byHost) {
    const r = cache[host];
    rows.delete(host);
    if (!r || !tierOf(r.score) || (!r.email && !b.phone)) continue;
    kept++;
    rows.set(host, {
      name: b.name,
      email: r.email,
      phone: b.phone,
      website: b.website,
      area: b.area,
      city: b.city,
      type: b.venueType,
      capacity: r.capacity ? String(r.capacity) : "",
      sqft: r.sqft ? String(r.sqft) : "",
      score: String(r.score),
      tier: tierOf(r.score),
      evidence: r.signals.join("; "),
      evidencePage: r.page,
      inSponsorList:
        sponsorEmails.has(r.email) || (companyDomain(r.email) !== "" && sponsorDomains.has(companyDomain(r.email)))
          ? "yes"
          : "",
    });
  }

  const out = [...rows.values()].sort(
    (a, b) => areaRank(a.area) - areaRank(b.area) || Number(b.score) - Number(a.score) || a.name.localeCompare(b.name),
  );
  fs.writeFileSync(VENUES_CSV, stringify(out, { header: true, columns: [...COLUMNS] }));
  if (await pushTab("Venues", [...COLUMNS], out.map((r) => COLUMNS.map((c) => r[c])), "N")) {
    console.log("Google Sheet Venues tab updated.");
  }
  const strong = out.filter((r) => r.tier === "Strong").length;
  console.log(
    `Read ${done} site(s). Kept ${kept} venue(s) in "${area}". ` +
      `${VENUES_CSV} now has ${out.length} venue(s): ${strong} Strong, ${out.length - strong} Good.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
