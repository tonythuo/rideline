# RideLine — design

2026-12-17 · Twilio Voice AI Hackathon, Track 1 (Voice AI Agent) · deadline Jan 25, 2027, 5:00 pm PT · judging Feb 4–16

## Intent

Carpooling between Cape Town and other towns (Paarl, Stellenbosch, Worcester, Swellendam, Mossel Bay, George, Knysna …) happens in noisy WhatsApp/Facebook groups: drivers with empty seats post, riders scroll and ask "any lifts to George tomorrow?". RideLine is one phone number for that community plus a web dashboard. A driver calls and says their route; the AI dispatcher posts it. A rider calls and says where and when they want to go; the dispatcher recommends the best-matching rides and books a seat. A web app shows the same rides, a map, and bookings.

## Why

- Shuttles and buses are expensive; minibus taxis need showing up at a rank; informal lift groups need an account and scrolling.
- A phone call is the lowest-friction front door: hands-free for drivers, no app or data needed for riders.
- It is a voice agent that does real work against a real database — not a support bot (Twilio's innovation criterion).

## Goals

- **G1 Core app (no AI)**: driver posts a ride; rider searches origin + destination + time window → ranked rides with route-fit info and a map; rider books a seat; seats decrement. Persists in SQLite. Seeded places + sample rides.
- **G2 Route recommendations**: ranking function scores candidate rides for a request by route fit (detour km), time fit and seats; returns a plain-language reason per ride.
- **G3 Chat agent**: text chat page. Natural-language request → LLM tool-calling against the same search/book functions → top recommendations → books after confirmation. Never invents a ride. Doubles as the free dry-run for voice.
- **G4 Voice**: Twilio number + Conversation Relay. Same LLM agent and tools over a real phone call. Driver calls → publishes a ride; rider calls → gets a recommendation and books. Handles interruptions, unclear input, no match.
- **G5 Submission**: public repo with an open-source license visible at top; README; <3 min YouTube video showing a live call end-to-end in the first 15 s; dialable number; optional architecture diagram. Submitted by Jan 24.

## Non-goals (cut on purpose)

Accounts/passwords, payments, ratings/reviews, in-app chat, real-time GPS, push notifications, native apps, multi-language, recurring rides, admin moderation, rider "ride requests" waiting list, cancelling a ride or booking (no cancel page, endpoint or tool — statuses stay `active|full` and `booked`).

## Anti-goals (failure even if the code works)

- A generic support bot on a phone line.
- A chatbot answering from LLM memory instead of the database.
- A demo that only works with one rehearsed input.
- Silent failures: agent says "booked" when the DB write failed.
- Storing secrets in the repo or the client.

## Target users and demo story

- **Riders**: people in Cape Town without a car going home for a weekend or holiday, or travelling between towns (e.g. Paarl → George), who need a seat on a specific day.
- **Drivers**: people driving between Cape Town and other towns with empty seats, sharing fuel costs.
- **Identity = phone number** (caller ID on voice, typed number in the web UI).
- **Demo story**: Diego drives Cape Town → George tomorrow 8:30 with 2 seats (seeded). Thandi calls from Paarl wanting a ride to George: the agent matches Diego's ride (his route passes Paarl), explains the detour, and books her a seat. Driver gets an SMS. Dashboard shows the route and the booking.

## Constraints

- Twilio rules: Track 1; must use Conversation Relay (or Agent Connect / Media Streams / Elastic SIP); public repo + open-source license visible at top; text description; <3 min public YouTube video; dialable number or outbound-call trigger; project must stay testable until judging ends Feb 16; English; entrant must be age of majority; South Africa is not an excluded country.
- Twilio budget: $25 promo code (request now; pause Dec 23–Jan 4; first come first served; expires Jan 25 5 pm PT). SA local number $1.50/mo; inbound $0.0107/min; Conversation Relay $0.07/min. Keep ~$5–10 real balance so judge calls work Feb 4–16.
- Solo builder, ~5.5 weeks part-time. LLM and hosting costs are Tony's.
- South African phone numbers: accept `+27…` and local `0…` formats, store E.164.

## Decisions already made (Tony)

- Idea: carpooling + Twilio voice line, voice-first with a web dashboard.
- Audience: Cape Town intercity travellers.
- Staged build: 1 core app → 2 chat agent → 3 voice.
- Architecture rule: **one core, three front doors** — DB, geocoding and matching live in `lib/`; web UI, chat tools and voice tools all call the same functions.

## Calls made in this doc (change if you disagree)

- Working title **RideLine**; repo dir `rideline`; license MIT.
- Stack: Next.js (App Router) + TypeScript + SQLite + Tailwind.
- Map: Leaflet + OpenStreetMap tiles (no API key).
- Geocoding: seeded town table; unknown place → Nominatim lookup, else reject/ask.
- LLM: whichever API key Tony has, wrapped in one `lib/llm.ts`.
- Voice transport: Conversation Relay WebSocket on a custom Node server (Next + `ws`, one process), always-on host.
- No login. SMS confirmation to both sides on booking (cut if time runs short).

## How it works

### Pieces

- **Web UI** (`app/`): `/` rides board + map, `/post` post a ride, `/search` find a ride, `/ride/[id]` detail + book, `/chat` text agent.
- **API** (`app/api/`): rides CRUD/search, bookings, chat.
- **Agent** (`lib/agent.ts`, `lib/agent-tools.ts`): LLM loop with tool schemas — shared by chat and voice.
- **Voice** (`server.ts` + `lib/voice/`): Twilio number → TwiML `<Connect><ConversationRelay url="wss://…/ws">` → WebSocket texts with the agent.
- **Core** (`lib/`): `db.ts`, `geo.ts`, `matching.ts`, `rides.ts` (repo functions), `places.ts`.

### Data model

```
places   (id, name, lat, lng)                              -- seeded towns
rides    (id, driver_phone, driver_name, origin_id, dest_id,
          depart_at, seats_total, seats_left, note,
          status active|full, is_demo, created_at)
bookings (id, ride_id, rider_phone, rider_name, pickup_place_id,
          seats, status booked, created_at)
calls    (id, call_sid, phone, transcript_json, created_at)  -- optional, stage 3
```

Seed places: Cape Town CBD, Bellville, Somerset West, Stellenbosch, Paarl, Malmesbury, Worcester, Hermanus, Caledon, Swellendam, Mossel Bay, George, Knysna, Oudtshoorn.

**Pickup place**: a booking's `pickup_place_id` is the rider's stated origin — where they get in. On the web: `/search` carries the rider's origin into `/ride/[id]` (query param); the book form shows a place dropdown defaulting to the ride's origin. Chat and voice pass the rider's stated origin as `pickup_place_id`. Booking is rejected if the pickup is not after the ride origin and before the destination along the route (same `d(A,D) > d(A,O)` check). This is what lets Thandi board in Paarl on Diego's Cape Town→George ride.

**Demo data lifetime**: demo rides carry `is_demo = 1` and are dated relative to the day the seed runs. `scripts/reseed-demo.ts` deletes only `is_demo` rides (and their bookings) and recreates them from today, so judge-made rides/bookings survive. Run it from a daily cron on the host (or on server start) so rides are always "tomorrow" through judging (Feb 4–16) and seats are restored after test calls.

### Route recommendations (`lib/matching.ts`)

Input: `{ origin, destination, earliest, latest, target_time? }` (ISO times). Whole-day request → `earliest`/`latest` span the day, `target_time` absent. Named time → window `target_time ± 2 h`.

1. Filter: `status = active`, `seats_left ≥ 1`, `depart_at` inside the time window.
2. **Route fit**: `detour_km = d(A,O) + d(O,D) + d(D,B) − d(A,B)` using haversine on the ride's origin A, dest B and rider origin O, dest D. Require `d(A,O) < d(A,D) ≤ d(A,B)`: pickup before the rider's destination (no going backwards) and the ride's destination at or beyond the rider's (the ride actually gets there).
3. **Time fit**: `0` when `target_time` is absent (whole-day request); otherwise `|depart_at − target_time|` in hours.
4. Score = `detour_km + 15 × time_fit_hours`; lower is better; tie-break on earlier departure, then more seats left.
5. Return top 5 as `{ ride, detour_km, depart_at, reason }`, reason like "Leaves Cape Town 08:30, passes 6 km from Paarl, about 15 min detour".

Sanity tests: Cape Town→George ride scores 0 detour for a Cape Town→George request; Paarl→George request ranks that ride ahead of a Cape Town→Knysna ride; same origin/destination = 0; a Cape Town→Paarl ride never matches a Cape Town→George request.

### Stage 1 — Core web app (target Jan 1)

- Pages: `/` board + map; `/post` (name, phone, origin, dest, date, time, seats 1–4, note); `/search` (origin, dest, date, time window → ranked list + map); `/ride/[id]` (detail + book: name, phone, pickup place, seats; pickup arrives as a query param from search, defaults to the ride's origin).
- API: `POST /api/rides`, `GET /api/rides?from&to&date&time` (`time` optional → ±2 h window; absent → whole day; no params → board list), `GET /api/rides/[id]`, `POST /api/rides/[id]/bookings` (JSON fields camelCase, e.g. `pickupPlaceId`).
- Validation at the boundary: phone SA format → E.164, seats integer 1–4, `depart_at` in the future, origin ≠ destination, place must exist. Booking in a transaction; seats_left > 0 or 409.
- States: empty board, no matches ("try a wider time"), loading, visible errors.
- Seed script.
- Done when: post → search → book → seats decrement → reload persists; map draws routes; empty DB does not crash.

### Stage 2 — Chat agent (target Jan 8)

- `/chat` page → `POST /api/chat` with the message list. Server runs the LLM with a system prompt and tool schemas:
  - `search_rides({ origin, destination, date_or_window })` → `lib/matching.ts`
  - `book_seat({ ride_id, name, phone, pickup_place_id, seats })` → same repo function as web booking; `pickup_place_id` is the rider's stated origin
- Guardrails: tool inputs validated; recommendations quoted from tool results only; agent asks "book it?" and only calls `book_seat` after a yes; unknown place → ask which town; tool error → say so, do not claim success.
- Cheap model for iteration; no streaming in v1.
- Done when: simple match, no match, unknown place, book with confirmation, booking a full ride (error) all behave; the same tools file is reused by voice.

### Stage 3 — Voice (target Jan 21)

- Buy a SA local number (+27 21 if available); inbound webhook returns TwiML `<Connect><ConversationRelay url="wss://…/ws">`; validate Twilio request signatures; check `from` before writing.
- WS server speaks the Conversation Relay protocol (start → greeting; `prompt` → agent → `text` → `end`; handle `interrupt`). Start from Twilio's Node starter kit.
- First question: "Are you driving, or looking for a ride?"
  - Driver: origin, destination, date/time, seats → read back → confirm → `publish_ride` → confirm on call.
  - Rider: origin, destination, date/time → `search_rides` → describe the top match (departure, detour/time, seats) → confirm → `book_seat` → confirm + SMS.
- Voice UX: short sentences, one question at a time, read numbers back, repeat town names. No match → offer another day. Unclear → re-ask once, then fall back to the web app.
- Hosting: one always-on container (no sleep); secrets via env; spend guard (Twilio usage trigger / low-balance alert).
- Done when: a real phone call posts a ride that appears on the dashboard; a real call books a seat (booking in DB, SMS sent); mid-call change ("make it 9") works; no-match works.

### Deploy, demo, submission

- Deploy once voice works (target Jan 11): always-on host, HTTPS/WSS, domain.
- Dry-run: seeded rides + `/chat` + a scripted check of the demo path.
- Video <3 min: live call in the first 15 s, dashboard before/after, who it is for.
- README: what, who, architecture, how to run, env list, dry-run steps, how Twilio is used. MIT LICENSE committed; license shown on GitHub repo page (About).

## Timeline

| Dates | Work |
|---|---|
| Dec 17–23 | Register on Devpost; Twilio account + $25 promo code; Stage 1 scaffold, schema, API; Twilio hello-world call when the code arrives |
| Dec 24–Jan 1 | Stage 1 UI, map, matching, seeds; stage-1 done criteria |
| Jan 2–8 | Stage 2 chat agent + tests |
| Jan 9–15 | Stage 3 WebSocket + number + first live call; deploy |
| Jan 16–21 | Voice polish, SMS, error states, spend guard |
| Jan 22–23 | Video, README, license, submission text, architecture diagram |
| Jan 24 | Submit (deadline Jan 25, 5 pm PT) |

## Left to the builder

- LLM provider choice (use whatever key is at hand).
- Host choice for the voice server.
- Prompt and copy wording.
- Extra seed towns/routes.

## Open questions for Tony

None blocking — the builder check's four questions (pickup place, demo-data lifetime, time fit for a window, cancellation) are settled above as calls. Confirm or overrule these while reading:

1. Pickup = rider's stated origin (dropdown on `/ride/[id]`, carried from search).
2. Demo rides flagged `is_demo`, reseeded daily relative to today so judges get fresh "tomorrow" rides and full seats.
3. Whole-day requests score time fit as 0; named times use a ±2 h window and `|depart − target|` hours.
4. Cancellation is out of scope.

Still yours to pick when you're ready: LLM provider/key, host for the voice server, GitHub repo name + license (default MIT), and working mode for the new repo (default: you drive, I review).
