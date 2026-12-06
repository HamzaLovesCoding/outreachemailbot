/**
 * Scores how likely a place is to host GrandHacks: 200+ students, overnight,
 * San Francisco first. The score comes from evidence on the venue's own
 * website (stated capacity, floor area, event-rental wording, past
 * hackathons), plus a small boost for the kind of place it is.
 */

export interface VenueEvidence {
  capacity: number; // largest stated headcount found, 0 if none
  sqft: number; // largest stated floor area found, 0 if none
  signals: string[];
  score: number;
}

const SIGNALS: { label: string; re: RegExp; points: number }[] = [
  { label: "mentions hackathons", re: /hackathon/i, points: 4 },
  { label: "overnight / 24h", re: /\b(overnight|24\/7|24 hours|24-hour)\b/i, points: 2 },
  {
    label: "rents event space",
    re: /event (space|venue|rental)|venue rental|private events?|rent (our|the) space|host your (next )?event|book (the|our) space|meeting (and|&) event|conference (room|center|centre|facilit)|corporate events?/i,
    points: 2,
  },
  { label: "large hall", re: /ballroom|auditorium|theat(er|re)[- ]style|banquet|exhibit(ion)? hall|great hall|main hall|atrium/i, points: 2 },
  { label: "tech / community events", re: /tech (events?|meetups?)|meetups?|startup|founders|developers|workshops?/i, points: 1 },
  { label: "A/V + wifi", re: /wi-?fi|\ba\/v\b|projector|av equipment|audio[- ]visual/i, points: 1 },
  { label: "21+ only", re: /\b21\s*\+|21 and over|nightclub/i, points: -3 },
];

const TYPE_POINTS: Record<string, number> = {
  "Event venue": 3,
  "University / college": 2,
  "Coworking space": 2,
  "Community center": 1,
  Library: 1,
  "Museum / arts": 1,
  Theater: 1,
  "Large hotel": 2,
};

const NUM = String.raw`(\d{1,2},\d{3}|\d{2,5})`;
const CAPACITY_PATTERNS = [
  new RegExp(String.raw`(?:capacity|accommodat\w*|holds?|seats?|seating|up to|max(?:imum)?|fits?)[^\d.]{0,25}?${NUM}\s*\+?\s*(?:guests|people|persons|attendees|participants|pax|seated|standing|reception|theat(?:er|re)|banquet|classroom)`, "gi"),
  new RegExp(String.raw`capacity(?: of|:)?\s*${NUM}`, "gi"),
  new RegExp(String.raw`${NUM}\s*(?:seated|standing|theat(?:er|re)[- ]style|banquet[- ]style|classroom[- ]style)`, "gi"),
];
const SQFT_PATTERN = new RegExp(String.raw`${NUM}\s*(?:sq\.?\s*ft|square[- ]f(?:ee|oo)t)`, "gi");

function largest(text: string, patterns: RegExp[], max: number): number {
  let best = 0;
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const n = Number(m[1].replace(",", ""));
      if (n > best && n <= max) best = n;
    }
  }
  return best;
}

/** Visible text only: drop scripts, styles and tags so numbers in code don't count. */
export function visibleText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

export function scoreVenue(text: string, type: string, osmCapacity: number): VenueEvidence {
  const capacity = Math.max(largest(text, CAPACITY_PATTERNS, 5000), osmCapacity || 0);
  const sqft = largest(text, [SQFT_PATTERN], 500_000);
  const signals: string[] = [];
  let score = TYPE_POINTS[type] ?? 0;

  for (const s of SIGNALS) {
    // Every hotel is open 24 hours; that says nothing about overnight events.
    if (/hotel/i.test(type) && s.label === "overnight / 24h") continue;
    if (s.re.test(text)) {
      score += s.points;
      signals.push(s.label);
    }
  }
  if (capacity >= 200) {
    score += 4;
    signals.push(`holds ${capacity}`);
  } else if (capacity >= 120) {
    score += 1;
    signals.push(`holds ${capacity}`);
  } else if (capacity > 0) {
    score -= 4;
    signals.push(`only ${capacity}`);
  }
  if (sqft >= 5000) {
    score += 2;
    signals.push(`${sqft.toLocaleString("en-US")} sq ft`);
  }
  return { capacity, sqft, signals, score };
}

/** Strong: clear evidence of a big rentable space. Good: worth a look. */
export function tierOf(score: number): string {
  return score >= 8 ? "Strong" : score >= 5 ? "Good" : "";
}
