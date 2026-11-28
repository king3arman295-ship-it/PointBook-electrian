# PointBook

A phone-first web app for electricians in Pakistan. Walk a house, tap each sheet, plug and light as you see it, and leave with a full material list, a load figure and a priced report you can send on WhatsApp.

It is a static page plus one serverless function, built to deploy on Vercel with no build step.

## Contents

1. What it does
2. Files
3. Deploy on Vercel
4. Environment variables
5. Using it on site
6. How the numbers are worked out
7. The GPT function
8. Data and privacy
9. Changing the catalog, rooms and rules
10. Tests
11. Limits and next steps

---

## 1. What it does

**Jobs.** One job per site: client, phone, address, plot size, covered area, floors, type of work. Jobs can be copied and deleted. A sample job (the original handwritten list) is loaded on first open.
- **Finished jobs.** On the report, *Mark job as finished* moves the job to *Finished jobs*. It keeps its count, photos and the rates of that day, so changing your rate list later does not change an old report. A finished job cannot be counted into by mistake; *Reopen* unlocks it (and puts it back on your current rates). Finished jobs can be searched by client, address, phone or reference.

**Survey (the walk-through).**
- Add rooms by type and floor. Each room keeps its own count and notes.
- Tap an item to add one. Tap the number to type a quantity. Minus removes one.
- Items are grouped: Sheets, Switches and plugs, Lights and fans, DB and breakers, Wire and cable, Pipe and boxes, Bell/intercom/data, Hardware. "Most used" opens first.
- Item names use trade words (Sheet 8+2, Light plug, Small tikki, Breaker kangi) with an Urdu name under each.
- **Quick add**: type, paste or speak a list ("8+2 sheet 2, ceiling light 12, AC switch 1"). The old paper format ("Sheet = 8+2 = x24") is read as it is.
- **Typical items**: fill a bedroom, kitchen, lounge and so on with a usual set, then correct the numbers.
- **Copy this room**: for the second and third bedroom.
- Add your own items at any time.
- **Photos**: each room has *Photos* — take one with the camera or pick from the gallery. They are shrunk to about 1600 px, kept on the phone with the job, and printed on the report when the layout is *By room*.

**Estimate (before the visit).**
- Enter covered area, floors, rooms, AC points, geysers, pumps, finish, supply, UPS or solar.
- *Quick estimate* works offline from built-in rules and gives a room-by-room draft, the load, main breaker and main cable.
- *Estimate with GPT* sends the same details plus the rule-based list to GPT, which corrects it and adds warnings.
- One tap turns the estimate into rooms you then correct on site. If the open job already has a count, the app offers to start a new job with the estimate (or to replace the count). It never adds an estimate on top of an existing count, so two houses do not get mixed.

**Report.**
- "Did you forget anything?" lists what follows from the count: back boxes for each sheet, fan boxes and hooks, breakers by circuit, kangi ways, DB and earth breakers, wire coils, pipe lengths, tape, screws, earthing. Add one or all.
- *Ask GPT to check the list* looks for gaps a rule cannot see.
- Load: connected load, running load, single or three phase, current, main breaker, main cable.
- Costing: your rate for each item, labour for each point / each sq ft / one amount, other charges, discount.
- Layout by item (for the client and the shop) or by room (for the crew).
- Send: WhatsApp to the client, WhatsApp list to the shop (no prices), copy, print or save PDF, CSV.

**Rates.** Your rate list, reused in every report. No prices are built in, because they change by city, brand and week. Instead:
- **Prices from the internet.** *Fill missing rates* and *Update all web prices* (Rates tab) and *Get today's prices from the web* (Report) ask the server to search the web for current shop prices in Pakistan, in your city if you set one. Each web price shows its brand, date and a link to the page it came from. When you open a report, items with no rate at all are looked up by themselves (at most once a week per item).
- A rate you type is always yours: a web lookup never replaces it. Change a web price and it becomes your rate. This needs the GPT key (see below).

**Settings.** Business name and phone for the report, terms, share of load running together, GPT language (English, Roman Urdu, Urdu), voice language, backup and restore.

**Works offline.** After the first visit the app opens with no signal. Only the GPT buttons need the internet. It can be installed on the home screen.

---

## 2. Files

```
index.html              The whole app: page, styles and script in one file
api/estimate.js         Serverless function that talks to OpenAI (keeps the key off the phone)
sw.js                   Service worker for offline use
manifest.webmanifest    Install-to-home-screen details
icon.svg, icon-*.png    App icons
vercel.json             Function time limit and headers
tests/rules.test.js     Checks the calculation rules with Node
```

`index.html` has one `<script>` in two labelled parts:

- **Part 1: catalog and calculation rules.** No page code. `RULES`, `CATS`, `SHEETS`, `BASE` (items), `TEMPLATES` (rooms), and the functions `parseLocal`, `loadCalc`, `derive`, `estimateOffline`.
- **Part 2: the app.** Screens, storage, sharing and the calls to `/api/estimate`.

---

## 3. Deploy on Vercel

**From GitHub**

1. Put this folder in a new GitHub repository.
2. On vercel.com choose Add New, Project, and import the repository.
3. Framework preset: Other. Leave build command and output directory empty.
4. Deploy.
5. Open Project, Settings, Environment Variables. Add `OPENAI_API_KEY` (and `APP_PIN` if you want one). Redeploy so the function picks them up.

**From your computer**

```
npm i -g vercel
cd pointbook
vercel            # first run links the project and makes a preview
vercel env add OPENAI_API_KEY
vercel --prod
```

Open the address on the phone and choose "Add to Home screen" (or "Install on this phone" on the Jobs screen when the browser offers it).

When you change `index.html`, raise the version in `sw.js` (`pointbook-v1` to `pointbook-v2`) so phones drop the old copy.

---

## 4. Environment variables

| Name | Needed | What it does |
| --- | --- | --- |
| `OPENAI_API_KEY` | For the GPT buttons | Your OpenAI key. Stays on the server. |
| `OPENAI_MODEL` | No | Model id. Default `gpt-5.4-mini`. |
| `OPENAI_BASE_URL` | No | Default `https://api.openai.com/v1`. Any OpenAI-compatible endpoint works for estimates. The price search works with OpenAI (`web_search`), Groq (`browser_search` on the gpt-oss models) and OpenRouter (the `web` plugin); other services are tried in that order. |
| `OPENAI_PRICE_MODEL` | No | Model for the price search. Default: `openai/gpt-oss-20b` on Groq (its daily token limit is separate from the estimate model's, and a web search uses many tokens), otherwise the same as `OPENAI_MODEL`. It must be a model that can search the web on your service (on Groq: `openai/gpt-oss-120b` or `openai/gpt-oss-20b`). |
| `APP_PIN` | No | If set, the phone must send the same PIN (Settings, GPT access PIN). Stops strangers who find your address from spending your credits. |

Without a key the app still works. The quick estimate, the survey, the report and "Did you forget anything?" do not use GPT.

Set a monthly spending limit in your OpenAI account as well.

---

## 5. Using it on site

1. **Before the visit**: New job, then Estimate. Pick a preset or enter the area and rooms, press Quick estimate, then "Create rooms from this estimate". You arrive with a draft.
2. **On site**: Survey. Open each room and correct the numbers as you look around. Use Quick add or the mic if typing is slow. Add notes in Room options.
3. **Before you leave**: Report. Press "Add all" under "Did you forget anything?" and remove what you do not want. Type rates for anything new. Set labour. Send the estimate to the client and the plain list to the shop.
4. **Now and then**: Settings, Download backup.

---

## 6. How the numbers are worked out

All of these sit in `RULES` at the top of the script. Change them to match how you work.

| Rule | Default |
| --- | --- |
| Light and fan points on one lighting breaker | 12 |
| Plugs on one plug breaker | 10 |
| One breaker each for | AC, power plug, motor (single pole); geyser (double pole) |
| 3/.029 wire for each light or fan point | 9 m |
| 7/.029 wire for each plug location | 14 m |
| 7/.036 wire for each AC, power, geyser or motor point | 30 m |
| Earth wire | 5 m for each plug location, 15 m for each heavy point |
| Pipe for each point (new construction only) | 3.5 m, sold in 10 ft lengths |
| Junction boxes | 1 for every 4 light points |
| Coil length | 90 m |
| Kangi ways | single breakers plus 8%, rounded up to 5 |
| DB and earth breaker | 1 on each floor |
| Three phase | when running load is above 5 kW |

**Load.** Watts per item: ceiling light 12, holder 15, fan 80, each socket on a sheet or light plug 100, power plug 1,000, AC 1,800 (1.5 ton), geyser 3,000, motor 750. Running load is connected load times the share running together (60% by default, set in Settings), unless the client told you the load.

**Current.** Single phase: W / (230 x 0.9). Three phase: W / (1.732 x 400 x 0.9).

**Main breaker.** The next standard size above 1.25 x current, never below 32 A.

**Main cable.** Up to 32 A: 6 mm² (7/.044). 40 A: 10 mm² (7/.052). 63 A: 16 mm² (7/.064). 80 A: 25 mm² (19/.052). 100 A: 35 mm² (19/.064).

**Suggestions.** Exact items (boxes, fan boxes, DB) are suggested whenever you have fewer than needed. Thumb-rule items (breakers, wire, pipe) are suggested only when you have less than 85% of the figure.

These are planning figures. Long runs, voltage drop and the supply company's rules still need a check on site.

---

## 7. The GPT function

`GET /api/estimate` returns `{ ai, model, pin }` so the page can show whether GPT is switched on.

`POST /api/estimate` takes JSON with `task`, `pin`, `lang` and:

| Task | Sent | Returned |
| --- | --- | --- |
| `estimate` | `inputs` (site details), `baseline` (rule-based list), `baseline_load`, `catalog` | `summary`, `load`, `items[]`, `warnings[]`, `assumptions[]` |
| `review` | `job`, `rooms[]`, `totals[]`, `load`, `app_suggestions[]`, `catalog` | `summary`, `missing[]`, `warnings[]`, `tips[]` |
| `parse` | `text`, `catalog` | `items[]`, `unclear[]` |
| `prices` | `items[]` (up to 40 of `{ id, name, unit }`), `city` | `prices[]` of `{ id, rate, brand, source }`, `note`, `as_of`. Uses the web search of your AI service. A price is kept only when the reply shows a real search, and only with a source link from a page that search read. The app asks for 4 items at a time, two requests at once, and stops at once when the service reports a rate or daily limit. |

Each item is `{ id, name, cat, unit, qty, reason }`. `id` is a catalog id, or `null` for something new, which the app then adds as your own item.

The function checks the PIN, caps the request size, asks for JSON, cleans the answer (known categories and units, sane quantities, capped lengths) and passes OpenAI's error text on in plain words. If GPT fails, the app falls back to the built-in rules.

---

## 8. Data and privacy

- Jobs, rates and settings are stored in the browser on that phone (localStorage); photos in the browser's IndexedDB. There is no account and no database. A different phone starts empty. The app asks the browser to keep this data even when the phone runs short of space.
- Clearing browser data or losing the phone loses the jobs. Use Settings, Download backup. The backup file includes the photos.
- The GPT buttons send site details, room names, room notes and the counted list to your function and on to OpenAI. Client name, phone, address and photos are not sent. The price search sends only item names, units and your city.

---

## 9. Changing the catalog, rooms and rules

- **Add or rename an item**: edit `BASE` in Part 1. Each row is id, name, Urdu name, group, unit, watts, counts as a point (1 or 0), kind, other names people type. Keep ids as they are once jobs exist.
- **Add a sheet size**: add a row to `SHEETS`. Its back box is created for you.
- **Change typical rooms**: edit `TEMPLATES`.
- **Change thumb rules**: edit `RULES`.
- **Rename the app**: change the title, the header text and `manifest.webmanifest`.

Electricians can also add their own items inside the app without touching the code.

---

## 10. Tests

```
node tests/rules.test.js
```

`rules.test.js` reads Part 1 out of `index.html` and checks the list reader, the load, the suggested materials and the quick estimate against known answers. `prices.test.js` checks the web price search against fake replies from OpenAI, Groq and OpenRouter, with no key and no network.

---

## 11. Limits and next steps

**Limits**

- One phone, one set of data. No login, no sync between phones.
- No built-in prices. Web prices are what the search found on a shop page; check them before quoting.
- Photos are not sent on WhatsApp with the list; print or save the report as PDF (by room) to share them.
- Voice typing depends on the browser. Chrome on Android is the safest choice.
- GPT can be wrong. Treat its list as a second opinion.
- Load, breaker and cable sizes are for planning, not a design certificate.

**Good next steps**

- Accounts and cloud sync, so a team shares jobs and one rate list.
- Rate lists by shop or brand, and a price update from a sheet.
- Full Urdu screen text.
- A link the client can open to approve the estimate.
- DB schedule: which breaker feeds which room.
