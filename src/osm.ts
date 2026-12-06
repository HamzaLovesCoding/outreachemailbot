/**
 * Bay Area businesses from OpenStreetMap's free public Overpass API (no key).
 * Shared by the scraper and the organize script.
 */
import { LeadDetails } from "./contacts.js";
import { areaFor, classify, venueType } from "./places.js";

// south, west, north, east
export const AREAS: Record<string, string> = {
  sf: "37.70,-122.52,37.83,-122.35",
  peninsula: "37.40,-122.52,37.70,-122.10",
  southbay: "37.20,-122.10,37.50,-121.75",
  eastbay: "37.65,-122.35,37.95,-122.00",
  bay: "37.20,-122.55,37.95,-121.75",
};

// The main public server, then a public mirror. Both are busy at times.
const OVERPASS_URLS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
export const USER_AGENT = "GrandHacksOutreachBot/1.0 (student hackathon sponsor search)";

export interface Business extends LeadDetails {
  name: string;
  website: string;
  email: string; // from OSM tags, if the map already lists one
  phone: string;
  capacity: number; // OSM capacity tag, 0 if missing
  venueType: string; // label used by the venue finder only
}

interface OsmElement {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export async function fetchBusinesses(bbox: string): Promise<Business[]> {
  // Sponsor leads: offices, shops and trades with a website or email, plus
  // food places (good in-kind Bridge Builders candidates). Venues have their
  // own query below.
  const query = `[out:json][timeout:180];
(
  nwr["name"][~"^(office|shop|craft)$"~"."]["website"](${bbox});
  nwr["name"][~"^(office|shop|craft)$"~"."]["contact:website"](${bbox});
  nwr["name"]["amenity"~"^(restaurant|cafe|fast_food)$"]["website"](${bbox});
  nwr["name"]["email"](${bbox});
  nwr["name"]["contact:email"](${bbox});
);
out center tags;`;
  return toBusinesses(await postOverpass(query));
}

/** Places that could host a 200+ person event, with a website to check. */
export async function fetchVenues(bbox: string): Promise<Business[]> {
  const query = `[out:json][timeout:180];
(
  nwr["name"]["amenity"~"^(events_venue|conference_centre|exhibition_centre|coworking_space|community_centre|arts_centre|library|theatre|university|college)$"]["website"](${bbox});
  nwr["name"]["amenity"~"^(events_venue|conference_centre|exhibition_centre|coworking_space|community_centre)$"]["contact:website"](${bbox});
  nwr["name"]["office"="coworking"]["website"](${bbox});
  nwr["name"]["tourism"~"^(hotel|museum)$"]["website"](${bbox});
  nwr["name"]["leisure"="sports_hall"]["website"](${bbox});
);
out center tags;`;
  return toBusinesses(await postOverpass(query));
}

function toBusinesses(json: { elements: OsmElement[] }): Business[] {
  return json.elements
    .filter((e) => !unsuitableForMinors(e.tags ?? {}))
    .map((e) => {
      const t = e.tags ?? {};
      const lat = e.lat ?? e.center?.lat ?? NaN;
      const lon = e.lon ?? e.center?.lon ?? NaN;
      return {
        name: t.name ?? "",
        website: t.website ?? t["contact:website"] ?? "",
        email: (t.email ?? t["contact:email"] ?? "").split(";")[0].trim(),
        phone: (t.phone ?? t["contact:phone"] ?? "").split(";")[0].trim(),
        capacity: Number(t.capacity) || 0,
        area: areaFor(t["addr:city"] ?? "", lat, lon),
        city: t["addr:city"] ?? "",
        ...classify(t),
        venueType: venueType(t),
      };
    });
}

async function postOverpass(query: string): Promise<{ elements: OsmElement[] }> {
  let lastError = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = OVERPASS_URLS[attempt % OVERPASS_URLS.length];
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
      });
      if (res.ok) return (await res.json()) as { elements: OsmElement[] };
      lastError = `${url} returned HTTP ${res.status}`;
    } catch (err) {
      lastError = `${url}: ${String(err)}`;
    }
    console.log(`  Overpass busy (${lastError}), retrying...`);
    await new Promise((r) => setTimeout(r, 15_000 * (attempt + 1)));
  }
  throw new Error(`OpenStreetMap query failed: ${lastError}`);
}

// GrandHacks is an event for minors, so skip alcohol, tobacco, cannabis,
// gambling and adult businesses.
const UNSUITABLE: Record<string, RegExp> = {
  shop: /^(alcohol|wine|beverages|tobacco|e-cigarette|cannabis|erotic|weapons|pawnbroker|tattoo)$/,
  craft: /^(brewery|winery|distillery)$/,
  amenity: /^(bar|pub|biergarten|nightclub|casino|gambling|stripclub|brothel|swingerclub)$/,
  cuisine: /^(beer|wine)/,
  microbrewery: /^yes$/,
};

export function unsuitableForMinors(tags: Record<string, string>): boolean {
  if (Object.entries(UNSUITABLE).some(([k, re]) => re.test(tags[k] ?? ""))) return true;
  return /\b(brew(ery|ing|house|pub)?|tavern|saloon|liquors?|cannabis|dispensary|vape|smoke shop|taproom|winery|wine bar|wine cellar|hookah|tattoo|piercing|oaksterdam)\b/i.test(tags.name ?? "");
}

export function hostOf(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return "";
  }
}
