import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

export type ContactStatus = "not_sent" | "sent" | "followed_up" | "responded";

export interface Contact {
  name: string;
  email: string;
  status: ContactStatus;
  threadId: string;
  sentDate: string; // YYYY-MM-DD, empty until initial email is sent
  followUpDate: string; // YYYY-MM-DD, empty until follow-up is sent
  // Lead details for the team (see src/places.ts). Not used to send.
  area: string;
  city: string;
  type: string;
  sponsorFit: string; // High / Medium / Low chance of sponsoring
  ask: string; // what to ask for: cash, food donation, hardware, grant...
}

export type LeadDetails = Pick<Contact, "area" | "city" | "type" | "sponsorFit" | "ask">;

const COLUMNS = [
  "name",
  "email",
  "status",
  "threadId",
  "sentDate",
  "followUpDate",
  "area",
  "city",
  "type",
  "sponsorFit",
  "ask",
] as const;

const VALID_STATUSES: ReadonlySet<string> = new Set([
  "not_sent",
  "sent",
  "followed_up",
  "responded",
]);

export function loadContacts(csvPath: string): Contact[] {
  const raw = fs.readFileSync(csvPath, "utf8");
  const rows: Record<string, string>[] = parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  return rows.map((row, i) => {
    const status = row.status || "not_sent";
    if (!VALID_STATUSES.has(status)) {
      throw new Error(
        `Row ${i + 2} of ${csvPath}: unknown status "${status}" for ${row.email}`,
      );
    }
    if (!row.email) {
      throw new Error(`Row ${i + 2} of ${csvPath}: missing email`);
    }
    return {
      name: row.name ?? "",
      email: row.email,
      status: status as ContactStatus,
      threadId: row.threadId ?? "",
      sentDate: row.sentDate ?? "",
      followUpDate: row.followUpDate ?? "",
      area: row.area ?? "",
      city: row.city ?? "",
      type: row.type ?? "",
      sponsorFit: row.sponsorFit ?? "",
      ask: row.ask ?? "",
    };
  });
}

/**
 * Persist all contacts. Written atomically (temp file + rename) so a crash
 * mid-write can never leave a truncated CSV behind.
 */
export function saveContacts(csvPath: string, contacts: Contact[]): void {
  const csv = stringify(contacts, { header: true, columns: [...COLUMNS] });
  const tmpPath = path.join(
    path.dirname(csvPath),
    `.${path.basename(csvPath)}.tmp`,
  );
  fs.writeFileSync(tmpPath, csv, "utf8");
  fs.renameSync(tmpPath, csvPath);
}

/** Shared inboxes: two different businesses can both use gmail.com, so never dedupe on these. */
const FREE_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "hotmail.com", "outlook.com",
  "live.com", "msn.com", "aol.com", "icloud.com", "me.com", "comcast.net",
  "sbcglobal.net", "att.net", "proton.me", "protonmail.com", "ymail.com",
]);

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** The company a contact belongs to, or "" for free-mail addresses. */
export function companyDomain(email: string): string {
  const domain = normalizeEmail(email).split("@")[1] ?? "";
  return FREE_MAIL_DOMAINS.has(domain) ? "" : domain.replace(/^www\./, "");
}

export interface MergeResult {
  added: Contact[];
  skippedDuplicate: number;
  skippedInvalid: number;
}

/**
 * Append new leads as not_sent, skipping anyone already in the list by email
 * OR by company domain, so a business is never emailed twice through a
 * second address (info@ and sales@ at the same company count as one).
 * Existing rows are never modified.
 */
export function mergeContacts(
  existing: Contact[],
  incoming: ({ name: string; email: string } & Partial<LeadDetails>)[],
): MergeResult {
  const emails = new Set(existing.map((c) => normalizeEmail(c.email)));
  const domains = new Set(existing.map((c) => companyDomain(c.email)).filter(Boolean));
  const result: MergeResult = { added: [], skippedDuplicate: 0, skippedInvalid: 0 };

  for (const lead of incoming) {
    const email = normalizeEmail(lead.email);
    if (!EMAIL_RE.test(email)) {
      result.skippedInvalid++;
      continue;
    }
    const domain = companyDomain(email);
    if (emails.has(email) || (domain && domains.has(domain))) {
      result.skippedDuplicate++;
      continue;
    }
    emails.add(email);
    if (domain) domains.add(domain);
    const contact: Contact = {
      name: lead.name.trim() || domain || email,
      email,
      status: "not_sent",
      threadId: "",
      sentDate: "",
      followUpDate: "",
      area: lead.area ?? "",
      city: lead.city ?? "",
      type: lead.type ?? "",
      sponsorFit: lead.sponsorFit ?? "",
      ask: lead.ask ?? "",
    };
    existing.push(contact);
    result.added.push(contact);
  }
  return result;
}
