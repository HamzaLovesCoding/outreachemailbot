/**
 * Read-only check that the bot can reach the Google Sheet. Run with:
 *   npm run sheet:check
 *
 * Needs SHEET_ID plus the sending account's login (client_id, client_secret,
 * GMAIL_REFRESH_TOKEN) in .env. Reads the tab names, the Sponsors header and
 * the "Do not email" list. Writes nothing and sends nothing.
 */
import { REQUIRED_TABS, SHEET_ID, SPONSORS_HEADER, checkSheet } from "../src/sheet.js";

async function main(): Promise<void> {
  if (!SHEET_ID) throw new Error("SHEET_ID is not set (add it to .env)");
  const { tabs, sponsorsHeader, blockedCount } = await checkSheet();

  const problems: string[] = [];
  for (const tab of REQUIRED_TABS) {
    if (!tabs.includes(tab)) problems.push(`missing tab "${tab}"`);
  }
  if (sponsorsHeader.join(",") !== SPONSORS_HEADER.join(",")) {
    problems.push(`Sponsors header is [${sponsorsHeader.join(", ")}], expected [${SPONSORS_HEADER.join(", ")}]`);
  }

  console.log(`Tabs: ${tabs.join(", ")}`);
  console.log(`"Do not email" lists ${blockedCount} email(s)/domain(s).`);
  if (problems.length) {
    console.log(`NOT READY:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log("Sheet connection OK.");
}

main().catch((err) => {
  console.error(`Sheet check failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
