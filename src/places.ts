/**
 * Where a lead is and whether it could host the event, worked out from its
 * OpenStreetMap location and tags. GrandHacks is in San Francisco, so SF
 * leads are emailed first, then the rest of the Bay Area by distance.
 */

export const AREA_ORDER = ["San Francisco", "Peninsula", "East Bay", "South Bay", "North Bay"] as const;

export function areaRank(area: string): number {
  const i = AREA_ORDER.indexOf(area as (typeof AREA_ORDER)[number]);
  return i < 0 ? AREA_ORDER.length : i;
}

// The address city wins when OSM has one; coordinates are the fallback.
const CITY_AREA: Record<string, string> = Object.fromEntries(
  Object.entries({
    "San Francisco": ["san francisco", "treasure island"],
    Peninsula: [
      "daly city", "colma", "brisbane", "south san francisco", "san bruno", "millbrae", "pacifica",
      "burlingame", "hillsborough", "san mateo", "foster city", "belmont", "san carlos", "redwood city",
      "menlo park", "atherton", "east palo alto", "palo alto", "stanford", "portola valley", "woodside",
      "half moon bay", "el granada", "moss beach", "montara", "los altos hills",
    ],
    "South Bay": [
      "los altos", "mountain view", "moffett field", "sunnyvale", "santa clara", "san jose", "cupertino",
      "campbell", "saratoga", "los gatos", "monte sereno", "milpitas", "alviso",
    ],
    "East Bay": [
      "oakland", "berkeley", "emeryville", "albany", "el cerrito", "richmond", "piedmont", "alameda",
      "san leandro", "san lorenzo", "castro valley", "hayward", "union city", "fremont", "newark",
      "pleasanton", "dublin", "livermore", "san ramon", "danville", "walnut creek", "lafayette",
      "orinda", "moraga", "concord", "pleasant hill", "el sobrante", "kensington", "alamo", "sunol",
    ],
    "North Bay": [
      "sausalito", "mill valley", "tiburon", "belvedere", "larkspur", "corte madera", "greenbrae",
      "kentfield", "ross", "san anselmo", "san rafael", "fairfax",
    ],
  }).flatMap(([area, cities]) => cities.map((c) => [c, area])),
);

export function areaFor(city: string, lat: number, lon: number): string {
  return CITY_AREA[city.trim().toLowerCase()] ?? areaOf(lat, lon);
}

/**
 * Rough Bay Area regions from coordinates. The lines follow the shoreline
 * closely enough for outreach ordering, not for legal city limits.
 */
export function areaOf(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
  if (lat >= 37.708 && lat <= 37.835 && lon >= -122.52 && lon <= -122.355) return "San Francisco";
  if (lat > 37.835) return lon < -122.42 ? "North Bay" : "East Bay";
  if (lat >= 37.48) {
    if (lon > -122.2 || (lat > 37.7 && lon > -122.34)) return "East Bay";
    return "Peninsula";
  }
  return lon < -122.11 ? "Peninsula" : "South Bay";
}

const FIT_ORDER = ["High", "Medium", "Low"];
export function fitRank(fit: string): number {
  const i = FIT_ORDER.indexOf(fit);
  return i < 0 ? FIT_ORDER.length : i;
}

export interface Classification {
  type: string;
  sponsorFit: string; // High / Medium / Low chance of sponsoring a student hackathon
  ask: string; // what to ask this kind of business for
}

const EDUCATION_NAME = /\b(tutor\w*|learning|academy|coding|code|stem|robotics|math\w*|kumon|mathnasium|test prep|science|engineering|computer)\b/i;
const TECH_NAME = /\b(software|labs?|ai|robotics|technolog\w*|systems|data|cloud|digital|semiconductor|devices?|networks?)\b/i;

/**
 * How likely a business is to sponsor GrandHacks, and what to ask for. Based
 * on the kind of business (OSM tags plus a few name words), so it is a
 * starting point for prioritizing, not a promise. Tech and education
 * businesses want to reach student coders; food and electronics shops are
 * the best in-kind (Bridge Builders) asks; nonprofits, churches, libraries and
 * hotels rarely give, so they go to the bottom of the queue.
 */
export function classify(tags: Record<string, string>): Classification {
  const amenity = tags.amenity ?? "";
  const office = tags.office ?? "";
  const shop = tags.shop ?? "";
  const name = tags.name ?? "";
  const c = (type: string, sponsorFit: string, ask: string): Classification => ({ type, sponsorFit, ask });

  if (office === "foundation") return c("Foundation", "High", "Grant");
  if (/^(it|software|telecommunication|engineer|research|engineering)$/.test(office) || (office === "company" && TECH_NAME.test(name)))
    return c("Tech company", "High", "Cash, credits or prizes");
  if (/^(electronics|computer|mobile_phone|hifi|robot|video_games|games|model|hobby|radiotechnics)$/.test(shop))
    return c("Electronics / hobby shop", "High", "Hardware or prizes");
  if (office === "educational_institution" || /^(language_school|music_school|prep_school)$/.test(amenity) ||
      ((office || shop || amenity === "school") && EDUCATION_NAME.test(name)))
    return c("Education / tutoring", "High", "Cash or prizes");

  if (/^(restaurant|cafe|fast_food|ice_cream|food_court)$/.test(amenity) ||
      /^(bakery|confectionery|deli|pastry|coffee|tea|supermarket|convenience|greengrocer|chocolate|frozen_food|farm|cheese)$/.test(shop))
    return c("Food", "Medium", "Food donation");
  if (amenity === "bank" || /^(financial|financial_advisor|insurance|estate_agent|lawyer|accountant|tax_advisor|property_management)$/.test(office))
    return c("Finance / real estate / legal", "Medium", "Cash");
  if (/^(dentist|doctors|clinic|orthodontist)$/.test(amenity) || /^(medical|physician)$/.test(office) || tags.healthcare)
    return c("Health", "Medium", "Cash");
  if (office === "company") return c("Company", "Medium", "Cash or prizes");
  if (amenity === "coworking_space" || office === "coworking") return c("Coworking space", "Medium", "Cash, prizes or space");
  if (office) return c("Office", "Medium", "Cash");

  if (/^(ngo|association|charity|religion|political_party|government|union)$/.test(office) ||
      /^(place_of_worship|community_centre|library|social_facility|townhall|arts_centre|theatre|school|university|college)$/.test(amenity) ||
      /^(museum|gallery)$/.test(tags.tourism ?? ""))
    return c("Nonprofit / public", "Low", "Promote to students");
  if (tags.tourism === "hotel") return c("Hotel", "Low", "Cash");
  if (shop) return c("Shop", "Low", "Prizes or gift cards");
  if (tags.craft) return c("Trades", "Low", "Cash");
  return c("Other", "Low", "Cash or prizes");
}

/** Hotels with ballrooms, used by the venue finder (not the sponsor list). */
export function isBigHotel(tags: Record<string, string>): boolean {
  return tags.tourism === "hotel" && (Number(tags.rooms) >= 150 || Number(tags.stars) >= 4 ||
    /hyatt|marriott|hilton|westin|sheraton|hotel nikko|intercontinental|fairmont|ritz|four seasons/i.test(`${tags.brand ?? ""} ${tags.name ?? ""}`));
}

/** Venue type labels for the venue finder. */
export function venueType(tags: Record<string, string>): string {
  const amenity = tags.amenity ?? "";
  if (/^(events_venue|conference_centre|exhibition_centre)$/.test(amenity)) return "Event venue";
  if (amenity === "coworking_space" || tags.office === "coworking") return "Coworking space";
  if (/^(university|college)$/.test(amenity)) return "University / college";
  if (amenity === "community_centre") return "Community center";
  if (amenity === "library") return "Library";
  if (amenity === "theatre") return "Theater";
  if (amenity === "arts_centre" || /^(museum|gallery)$/.test(tags.tourism ?? "")) return "Museum / arts";
  if (tags.tourism === "hotel") return isBigHotel(tags) ? "Large hotel" : "Hotel";
  if (tags.leisure === "sports_hall") return "Sports hall";
  return "Other";
}
