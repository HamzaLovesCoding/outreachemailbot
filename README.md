# GrandHacks Sponsor Outreach Bot

Finds business emails around the Bay Area, then runs daily Gmail outreach for
GrandHacks sponsorships: sends the initial ask (with the prospectus PDF
attached), watches each thread for a reply, and sends **at most one**
follow-up after 7 quiet days. `data/contacts.csv` is the shared record of who
has been emailed, so anyone doing targeted outreach (or a Claude connector)
can check it before contacting a business.

## Finding leads

```bash
npm run scrape -- --area sf --limit 300        # add up to 300 new leads
npm run scrape -- --area southbay --limit 1000
npm run scrape -- --area bay --limit 50 --dry  # preview, write nothing
npm run import -- leads.csv                    # add a hand-made list (name,email)
npm run organize                               # fill area/venue details, sort SF first
```

Every lead gets five extra columns (`src/places.ts`): **area** (San
Francisco, Peninsula, East Bay, South Bay, North Bay), **city**, **type**
(tech office, education, food, electronics shop...), **sponsorFit**
(`High`, `Medium` or `Low`, a guess from the kind of business) and **ask**
(what to ask that kind of business for, e.g. "Food donation" or "Hardware
or prizes"). The ask picks one tailored sentence in the email. The daily
run emails San Francisco leads first, then Peninsula, East Bay, South Bay,
North Bay, and High fit before Medium before Low within each area.

The scraper pulls businesses from OpenStreetMap (free, no API key), uses the
email the map lists or finds the public one on the business's own website
(homepage, then a contact page), and honors robots.txt. Areas: `sf`,
`peninsula`, `southbay`, `eastbay`, `bay`. It skips alcohol, tobacco,
cannabis, gambling and adult businesses because the hackers are minors.

**No company is emailed twice:** a lead is skipped if its email OR its
company domain is already in `data/contacts.csv` (info@ and sales@ at the
same company count as one). Gmail/Yahoo-style addresses are compared by full
address only. Re-runs skip websites already checked
(`data/.scrape-cache.json`, not committed).

## Finding venues (200+ students, overnight)

```bash
npm run venues -- --area sf      # San Francisco first
npm run venues -- --area bay     # whole Bay Area
npm run venues -- --area sf --rescore
```

Looks only at place types that can hold a big event (event venues,
conference centers, coworking spaces, universities, hotels, community
centers, libraries, museums, theaters), then reads each one's website:
the homepage plus up to four event / rental / capacity / contact pages.
Points come from evidence on those pages (`src/venues.ts`): a stated
capacity of 200+ (+4) or under 100 (-4), 5,000+ sq ft (+2), past
hackathons (+4), overnight or 24-hour access (+2, not counted for hotels),
event rental wording (+2), a ballroom or auditorium (+2), tech or community
events (+1), A/V and wifi (+1), 21+ only (-3), plus a small boost for the
kind of place. Only **Strong** (8+) and **Good** (5 to 7) places are kept,
in `data/venues.csv` and the sheet's **Venues** tab, sorted SF first. Each
row lists its evidence and the page it came from so a teammate can check it
in a minute.

Venues are **not** emailed by the bot. Asking for space is a different
conversation, so a person reaches out. `inSponsorList = yes` means the
place is also in the sponsor queue; add it to **Do not email** if someone
is already talking to them about space.

## Where the lists live

The real sponsor and venue lists are not in this repo, because the repo is
public. They live in the restricted Google Sheet below and, on the computer
that runs the scraper, in `data/private/` (git-ignored). Point the scripts
there in your local `.env`:

```
CONTACTS_CSV_PATH=data/private/contacts.csv
VENUES_CSV_PATH=data/private/venues.csv
```

`data/contacts.csv` in the repo is an empty template. The daily GitHub
workflow commits its send record to that file, so before turning on
`SENDING_ENABLED`, run the bot from a private repo (or move its record to
the sheet). Otherwise every contacted business would show up publicly.

## Google Sheet (shared view for the team)

Sheet: [GrandHacks Sponsor Outreach](https://docs.google.com/spreadsheets/d/1kMKw_h-aKyK_j-hDXTYGEgF2iCWxBYHDPI-hJfUMkCk/edit).
It is restricted to the GrandHacks team, so only people it is shared with can
open it. Ask a GrandHacks organizer for access.

`data/contacts.csv` stays the bot's memory. If the repo variable `SHEET_ID`
is set (the long id in the sheet's URL), the bot also:

- overwrites the **Sponsors** tab with the full list after every run, scrape
  and import, so teammates and the Claude connector can see who was emailed;
- reads the **Do not email** tab (column A, header in row 1): any email or
  company domain listed there is never cold-emailed. Use it for businesses
  someone is already talking to. If that tab can't be read, or `SHEET_ID`
  isn't set at all, the run sends no new emails that day rather than risk
  a double contact. (Replies and follow-ups are still handled.)

**The Sponsors and Venues tabs are rewritten by the bot.** Don't type notes
or change statuses there; they are overwritten on the next run. To stop the
bot emailing a business, add its email or domain (e.g. `acme.com`) to
**Do not email**, with who is handling it in column B.

**Keep the sheet restricted.** This repo is public and the link above is
visible to anyone, so never switch the sheet to "Anyone with the link".
The bot still reads the ID from the `SHEET_ID` repo variable or your local
`.env`, not from this README.

Setup: the sheet already has the Sponsors, Venues and Do not email tabs.
Share it (Editor) with the sending account, set `SHEET_ID`, re-run
`npm run authorize` so the refresh token includes the Sheets permission,
then run `npm run sheet:check` (read-only) to confirm the bot can reach it.

## Sending limits

- Plain Gmail account: keep the default 15 initial emails per run. Around
  20/day is where Gmail starts flagging new accounts.
- Google Workspace account: 500/day allowed. Raise slowly with the repo
  variable `MAX_INITIAL_SENDS_PER_RUN` (Settings > Secrets and variables >
  Actions > Variables), e.g. 30, then 60, then 100. With the 2 to 5 minute
  gap between sends, one run fits about 100 emails before the job timeout.
- Before the first real run, check the attachment in `Emailattachments/`
  has the real contact email and a confirmed Tax ID.

**Hard rule:** the bot never replies to a business. The moment any message
from someone other than the sending account appears in a thread, that
contact is marked `responded` and is permanently off-limits to the bot —
humans take over from there.

## How a daily run works (`src/send-and-check.ts`)

1. **Check replies** — every `sent` / `followed_up` contact's Gmail thread is
   inspected. Any external message ⇒ status `responded`, done forever.
2. **Follow-ups** — `sent` contacts with no reply after 7+ days get one
   follow-up in the same thread ⇒ `followed_up`. The thread is re-checked
   immediately before sending, so a reply arriving mid-run still cancels it.
3. **Initial sends** — up to **15** `not_sent` contacts per run get the
   intro email with all files from `Emailattachments/` attached ⇒ `sent`.

Every send is separated by a random 2–5 minute wait, and `data/contacts.csv`
is rewritten after every single action.

## One-time setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in `client_id` / `client_secret`
   (and the other OAuth fields) from your GCP Desktop-app credentials, plus
   `SENDER_NAME` and `SENDER_CONTACT` (both required, used in the signature).
3. `npm run authorize` — sign in with the sending account, then save the
   printed refresh token.
4. In the GitHub repo, add these **Actions secrets**: `client_id`,
   `project_id`, `auth_uri`, `token_uri`, `auth_provider_x509_cert_url`,
   `client_secret`, `GMAIL_REFRESH_TOKEN`, plus `SENDER_NAME` and
   `SENDER_CONTACT` for the signature.
5. Add the repo **variable** `SHEET_ID` (see the Google Sheet section).
6. **Off switch:** the workflow does nothing until the repo variable
   `SENDING_ENABLED` is set to `true`. Only set it once the sending
   account, the real contact email in the prospectus and the HCB approval
   are all in place. Delete the variable (or set it to anything else) to
   stop all sending immediately.
7. Commit and push — `.github/workflows/daily-send.yml` runs daily at
   16:00 UTC (or trigger it manually from the Actions tab). After each run
   it commits the updated `data/contacts.csv` back to the repo, which is how
   state survives between runs. If you edit the CSV by hand, pull first.

## Local commands

```bash
npm run send              # run one full daily cycle now
DRY_RUN=true npm run send # log everything, send/write nothing (still needs real creds)
npm run typecheck
```

## Mock testing (no Google account needed)

`MOCK_MODE=true` replaces the Gmail API with an in-memory fake
(`src/mockGmail.ts`), so you can watch a full run — batching, staggering,
reply detection, the one-time follow-up, the permanent `responded` lock —
without any credentials and without sending a single real email.

```bash
cp scripts/mock-data/contacts.seed.csv scripts/mock-data/contacts.csv
MOCK_MODE=true SENDER_NAME="Test" SENDER_CONTACT="test@example.org" \
  CONTACTS_CSV_PATH=scripts/mock-data/contacts.csv \
  MAX_INITIAL_SENDS_PER_RUN=2 \
  SEND_DELAY_MIN_MS=50 SEND_DELAY_MAX_MS=150 \
  npm run send
```

The seed CSV has one contact of each kind — `not_sent`, a quiet `sent`
contact due for follow-up, a `sent` contact whose thread already has a
reply, a too-recent `sent` contact, an already-`followed_up` contact, and
an already-`responded` contact — so one run exercises every branch. Run the
same command again on the same (now-updated) CSV to confirm nothing repeats:
no second follow-up, no re-sent initial emails. When done, delete or
re-copy `scripts/mock-data/contacts.csv` from the seed file to reset it —
the seed file itself is never modified by the script. (The seed dates are
fixed, so the "too new for follow-up" contact now gets one; that is expected.)

## Contact statuses (`data/contacts.csv`)

| status        | meaning                                            |
| ------------- | -------------------------------------------------- |
| `not_sent`    | queued; will get the initial email in a future run |
| `sent`        | initial email sent; watching thread for a reply    |
| `followed_up` | one follow-up sent; still watching, no more sends  |
| `responded`   | business replied — bot never touches them again    |
