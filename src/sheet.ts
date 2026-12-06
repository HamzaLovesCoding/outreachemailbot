/**
 * Optional Google Sheet mirror of the contact list, for teammates and the
 * Claude connector. Turned on by setting SHEET_ID (the long id in the sheet's
 * URL). The CSV stays the bot's real memory; the sheet is a copy plus one
 * input:
 *
 *   "Sponsors" tab      - overwritten with the full CSV after every run.
 *   "Do not email" tab  - column A, one email or company domain per row
 *                         (e.g. a business Dillion is already talking to).
 *                         The bot never cold-emails anything listed there.
 */
import { google, sheets_v4 } from "googleapis";
import { MOCK_MODE, getRefreshToken } from "./config.js";
import { Contact, companyDomain, normalizeEmail } from "./contacts.js";
import { createOAuthClient } from "./gmail.js";

export const SHEET_ID = process.env.SHEET_ID ?? "";
const CONTACTS_TAB = "Sponsors";
const BLOCK_TAB = "Do not email";
const HEADER = ["name", "email", "status", "threadId", "sentDate", "followUpDate", "area", "city", "type", "sponsorFit", "ask"];

/** True when the sending account's OAuth values are present (local .env or Actions secrets). */
function hasGoogleCredentials(): boolean {
  return Boolean(process.env.client_id && process.env.client_secret && process.env.GMAIL_REFRESH_TOKEN);
}

let warnedNoCredentials = false;

function getSheets(): sheets_v4.Sheets | null {
  if (!SHEET_ID || MOCK_MODE) return null;
  if (!hasGoogleCredentials()) {
    // Scrape/import/organize still save the CSV; the sheet just isn't refreshed.
    if (!warnedNoCredentials) {
      console.log("SHEET_ID is set but the Google login isn't (run `npm run authorize`), so the sheet was not updated.");
      warnedNoCredentials = true;
    }
    return null;
  }
  const auth = createOAuthClient();
  auth.setCredentials({ refresh_token: getRefreshToken() });
  return google.sheets({ version: "v4", auth });
}

/**
 * Emails and domains teammates have marked off-limits. Empty set only when
 * the sheet is switched off; if SHEET_ID is set but can't be read, this
 * throws so the caller skips new sends instead of ignoring the list.
 */
export async function readDoNotEmail(): Promise<Set<string>> {
  if (!SHEET_ID || MOCK_MODE) return new Set();
  const sheets = getSheets();
  if (!sheets) throw new Error("SHEET_ID is set but there is no Google login to read it with");
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: `'${BLOCK_TAB}'!A2:A`,
  });
  const values = (res.data.values ?? []).flat().map((v) => String(v).trim().toLowerCase().replace(/^@/, ""));
  return new Set(values.filter(Boolean));
}

export function isBlocked(email: string, blocked: Set<string>): boolean {
  const e = normalizeEmail(email);
  const domain = companyDomain(e);
  return blocked.has(e) || (domain !== "" && blocked.has(domain));
}

/** Overwrite a whole tab with a header and rows. No-op if the sheet is off. */
export async function pushTab(tab: string, header: string[], rows: string[][], lastColumn: string): Promise<boolean> {
  const sheets = getSheets();
  if (!sheets) return false;
  await sheets.spreadsheets.values.clear({ spreadsheetId: SHEET_ID, range: `'${tab}'!A:${lastColumn}` });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `'${tab}'!A1`,
    valueInputOption: "RAW",
    requestBody: { values: [header, ...rows] },
  });
  return true;
}

/** Read-only connection check used by `npm run sheet:check`. */
export async function checkSheet(): Promise<{ tabs: string[]; sponsorsHeader: string[]; blockedCount: number }> {
  const sheets = getSheets();
  if (!sheets) throw new Error("Sheet is off: set SHEET_ID and the Google login in .env first");
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SHEET_ID, fields: "sheets.properties.title" });
  const tabs = (meta.data.sheets ?? []).map((s) => s.properties?.title ?? "");
  const head = await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: `'${CONTACTS_TAB}'!A1:K1` });
  const blocked = await readDoNotEmail();
  return { tabs, sponsorsHeader: (head.data.values?.[0] ?? []).map(String), blockedCount: blocked.size };
}

export const SPONSORS_HEADER = HEADER;
export const REQUIRED_TABS = [CONTACTS_TAB, "Venues", BLOCK_TAB];

/** Overwrite the Sponsors tab with the current list. No-op if the sheet is off. */
export async function pushContacts(contacts: Contact[]): Promise<boolean> {
  const rows = contacts.map((c) => [c.name, c.email, c.status, c.threadId, c.sentDate, c.followUpDate, c.area, c.city, c.type, c.sponsorFit, c.ask]);
  return pushTab(CONTACTS_TAB, HEADER, rows, "K");
}
