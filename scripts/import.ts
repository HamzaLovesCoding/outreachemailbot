/**
 * Add a hand-made lead list to the contact CSV, with the same duplicate rules
 * as the scraper (same email or same company domain is skipped).
 *
 *   npm run import -- leads.csv       (CSV with "name" and "email" columns)
 *   npm run import -- leads.tsv       (TSV, no header: name<TAB>email)
 *   npm run import -- leads.csv --dry (report only, write nothing)
 */
import fs from "node:fs";
import { parse } from "csv-parse/sync";
import { CONTACTS_CSV_PATH } from "../src/config.js";
import { loadContacts, mergeContacts, saveContacts } from "../src/contacts.js";
import { pushContacts } from "../src/sheet.js";

const file = process.argv[2];
const dry = process.argv.includes("--dry");
if (!file) {
  console.error("Usage: npm run import -- <leads.csv|leads.tsv> [--dry]");
  process.exit(1);
}

const raw = fs.readFileSync(file, "utf8");
const leads: { name: string; email: string }[] = file.endsWith(".tsv")
  ? raw
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => {
        const [name = "", email = ""] = l.split("\t");
        return { name, email };
      })
  : (parse(raw, { columns: true, skip_empty_lines: true, trim: true }) as Record<string, string>[]).map(
      (r) => ({ name: r.name ?? "", email: r.email ?? "" }),
    );

const contacts = loadContacts(CONTACTS_CSV_PATH);
const result = mergeContacts(contacts, leads);
if (!dry) {
  saveContacts(CONTACTS_CSV_PATH, contacts);
  if (await pushContacts(contacts)) console.log("Google Sheet updated.");
}
console.log(
  `${dry ? "[dry] " : ""}Read ${leads.length} lead(s): added ${result.added.length}, ` +
    `skipped ${result.skippedDuplicate} duplicate(s) and ${result.skippedInvalid} invalid. ` +
    `${CONTACTS_CSV_PATH} now has ${contacts.length} contact(s).`,
);
