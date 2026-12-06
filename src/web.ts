/** Polite website fetching and email extraction, shared by the scrapers. */
import { companyDomain } from "./contacts.js";
import { USER_AGENT } from "./osm.js";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 1_500_000;

export async function getText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,text/plain" },
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/(html|plain)/i.test(type)) return null;
    const text = await res.text();
    return text.slice(0, MAX_HTML_BYTES);
  } catch {
    return null;
  }
}

/** Minimal robots.txt check: honor "Disallow" rules in the "User-agent: *" group. */
export async function allowedByRobots(origin: string, path: string): Promise<boolean> {
  const robots = await getText(`${origin}/robots.txt`);
  if (!robots) return true;
  let inStarGroup = false;
  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    const [key, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    if (/^user-agent$/i.test(key)) inStarGroup = value === "*";
    else if (inStarGroup && /^disallow$/i.test(key) && value && path.startsWith(value)) {
      return false;
    }
  }
  return true;
}

const EMAIL_IN_TEXT = /[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
const JUNK_EMAIL = /\.(png|jpe?g|gif|svg|webp|css|js)$|@2x|example\.|sentry|wixpress|domain\.com|email\.com|yourname|no-?reply|privacy|legal|abuse|dmca|unsubscribe|webmaster|postmaster/i;
const SPONSOR_LOCAL = /^(sponsor|partner|marketing|community|events?|giving|donations?|hello|info|contact|team|office)/i;

export function pickEmail(html: string, siteHost: string, preferred: RegExp = SPONSOR_LOCAL): string {
  const decoded = html.replace(/&#64;|%40|\[at\]/gi, "@");
  const found = [...new Set((decoded.match(EMAIL_IN_TEXT) ?? []).map((e) => e.toLowerCase()))]
    .filter((e) => !JUNK_EMAIL.test(e));
  // Only the business's own address, or a free-mail one (many small shops use
  // gmail). Anything else on the page is usually a web agency or vendor.
  const own = found.filter((e) => {
    const d = e.split("@")[1];
    return d === siteHost || d.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${d}`) || companyDomain(e) === "";
  });
  own.sort((a, b) => Number(preferred.test(b)) - Number(preferred.test(a)));
  return own[0] ?? "";
}

