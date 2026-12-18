# RideLine Stage 1 — Core App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working carpooling web app (no AI): a driver posts a ride, a rider searches route + day/time, sees ranked matches on a list and map, and books a seat that decrements atomically and survives reload.

**Architecture:** Next.js App Router. All domain logic lives in `lib/` (`db`, `places`, `geo`, `time`, `validation`, `matching`, `rides`, `demo`); pages are server components that call `lib/` directly, client components exist only for forms and the Leaflet map, and thin route handlers in `app/api/` expose the same functions (the Stage 2 chat tools and Stage 3 voice call these same `lib/` functions). SQLite via Node's built-in `node:sqlite` (`DatabaseSync`); file path from `DATABASE_PATH` (default `data/rideline.db`).

**Tech Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · `node:sqlite` · `leaflet` · vitest + tsx (dev only)

**Spec:** `docs/superpowers/specs/2026-12-17-rideline-design.md`

**Working mode:** Tony types; mentor reviews. Each task is one micro-step — commit when its checks pass.

## Global Constraints

- Node ≥ 24 (dev box: 26.13). No login, no cancellation, no payments; ride status is `active|full`, booking status is `booked`.
- User-entered dates/times are Cape Town (SAST, UTC+2). Store `depart_at` / `created_at` as ISO UTC strings (`new Date().toISOString()`); display in `Africa/Johannesburg`.
- Phone numbers are stored in E.164 (`+27…`); accept `072 123 4567` and `+27 72 123 4567`.
- Validation happens at the API boundary; errors are JSON `{ "error": string }` with 400 / 404 / 409 — never a 500 for bad input, never a silent success.
- `data/` and `.env*` are gitignored; no secrets in the repo or client bundle.
- Tests: `npm test` (vitest run) green before each commit; `npm run lint` and `npm run build` green at the end of each UI task.
- Runtime dependencies allowed: `leaflet` only. Dev dependencies: `vitest`, `tsx`, `@types/leaflet`. Any other dependency needs a one-line reason.
- DB-reading pages export `dynamic = "force-dynamic"` so `/` is never a stale build-time snapshot. In Next 16 `params` and `searchParams` are Promises — always `await` them.

## Review Focus

- **Last-seat double booking:** two requests for the last seat — one succeeds, the other gets 409, `seats_left` never goes negative.
- **Ride ends short / pickup past destination:** a CT→Paarl ride must not match a rider going to George; a pickup at or beyond the ride destination gets 400 `invalid_pickup`.
- **Phone normalization:** `072 123 4567` and `+27 72 123 4567` both store `+27721234567`; `12345` → 400, nothing saved.
- **Window edges across midnight:** named time ±2 h crossing midnight; a whole-day window includes 00:30 and 23:30 SAST departures and excludes the next day.
- **Bad input never 500s:** unknown place id, non-numeric ride id, malformed JSON → 4xx `{ error }`.

## File Structure

```
app/layout.tsx                        root layout, title RideLine, nav
app/page.tsx                          board: all rides + map + links
app/post/page.tsx                     post page (server) → PostRideForm
app/search/page.tsx                   GET search form + ranked results + map
app/ride/[id]/page.tsx                ride detail + BookForm
app/api/rides/route.ts                POST /api/rides, GET /api/rides[?from&to&date&time]
app/api/rides/[id]/route.ts           GET /api/rides/:id
app/api/rides/[id]/bookings/route.ts  POST /api/rides/:id/bookings
components/MapView.tsx                client Leaflet map (dynamic import inside useEffect)
components/PostRideForm.tsx           client form → POST /api/rides → /ride/[id]
components/BookForm.tsx               client form → POST bookings → confirmation
lib/types.ts                          Place, Ride, Booking, NewRide, NewBookingInput,
                                      SearchWindow, RankedRide
lib/geo.ts                            haversineKm
lib/time.ts                           formatSastTime, formatSastDateTime, parseSearchWindow
lib/validation.ts                     normalizeSAPhone, validateCreateRide, validateBookingInput
lib/places.ts                         SEED_PLACES (14 towns, ids 1–14), seedPlaces(db)
lib/db.ts                             openDb(path), getDb(), schema
lib/matching.ts                       rankRides (pure scoring + reason strings)
lib/rides.ts                          getPlacesMap, createRide, getRide, listRides,
                                      searchRides, bookSeat
lib/demo.ts                           reseedDemo
scripts/seed.ts                       schema + places + demo rides
scripts/reseed-demo.ts                reseedDemo only (daily cron / on server start)
scripts/smoke.mjs                     scripted end-to-end check over HTTP
tests/geo.test.ts                     tests/time.test.ts
tests/validation.test.ts              tests/db.test.ts
tests/rides.test.ts                   tests/matching.test.ts
tests/bookings.test.ts                tests/demo.test.ts
```

---

### Task 1: Scaffold, git, MIT license

**Files:**
- Create: Next.js scaffold via `create-next-app`, `LICENSE`
- Modify: `.gitignore` (add `data/`), `package.json` (`"license": "MIT"`)

**Interfaces:**
- Produces: a Next.js 16 + TS + Tailwind project where `npm run build` passes.

- [ ] **Step 1: Scaffold into the existing `rideline/` folder** (it only holds `docs/`, which create-next-app tolerates)

```bash
cd ~/hackathons/rideline
npx create-next-app@latest . --ts --tailwind --eslint --app --use-npm --yes
git init -b main   # skip if create-next-app already initialised the repo
```

If the linter prompt appears, choose ESLint; accept no `src/` dir and the default `@/*` alias.

- [ ] **Step 2: Add `data/` to `.gitignore`** and confirm `.env*` is already ignored.

- [ ] **Step 3: Add `LICENSE`** (MIT, `Copyright (c) 2026 Tony`), set `"license": "MIT"` in `package.json`.

- [ ] **Step 4: Verify and commit**

Run: `npm run build` — Expected: build succeeds.
```bash
git add -A && git commit -m "chore: scaffold Next.js app with design doc and MIT license"
```

---

### Task 2: Test tooling + geo + SAST time helpers

**Files:**
- Modify: `package.json` (dev deps, `"test": "vitest run"`)
- Create: `lib/geo.ts`, `lib/time.ts`, `tests/geo.test.ts`, `tests/time.test.ts`

**Interfaces:**
- Consumes: `SearchWindow` from `lib/types.ts` — define in this task: `{ earliest: string; latest: string; targetTime?: string }` (all ISO UTC).
- Produces:
  - `haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number`
  - `formatSastTime(iso: string): string` → `"08:30"`
  - `formatSastDateTime(iso: string): string` → contains `"19 Dec"` and `"08:30"`
  - `parseSearchWindow(date: string, time?: string): SearchWindow | null` — `date` = `YYYY-MM-DD`, optional `time` = `HH:MM` (24 h, 2-digit hour). No time → whole SAST day (`earliest` = date 00:00+02:00, `latest` = date 23:59:59.999+02:00, no `targetTime`). Time present → `targetTime` = date+time +02:00, `earliest`/`latest` = target ∓ 2 h. Returns ISO UTC (`toISOString()`). Invalid/missing date or time, impossible dates → `null`.

- [ ] **Step 1: Install dev deps and add the script**

```bash
npm i -D vitest tsx @types/leaflet
```
`package.json`: `"test": "vitest run"`.

- [ ] **Step 2: Write failing tests** `tests/geo.test.ts` and `tests/time.test.ts`:

```ts
// tests/geo.test.ts
import { describe, expect, it } from "vitest";
import { haversineKm } from "../lib/geo";

describe("haversineKm", () => {
  it("is 0 for the same point", () => {
    expect(haversineKm({ lat: -33.9249, lng: 18.4241 }, { lat: -33.9249, lng: 18.4241 })).toBe(0);
  });
  it("Cape Town CBD → George is ~372 km", () => {
    const km = haversineKm({ lat: -33.9249, lng: 18.4241 }, { lat: -33.963, lng: 22.4617 });
    expect(km).toBeGreaterThan(360);
    expect(km).toBeLessThan(385);
  });
  it("Cape Town CBD → Paarl is ~54 km", () => {
    const km = haversineKm({ lat: -33.9249, lng: 18.4241 }, { lat: -33.7342, lng: 18.9623 });
    expect(km).toBeGreaterThan(48);
    expect(km).toBeLessThan(60);
  });
});
```

```ts
// tests/time.test.ts
import { describe, expect, it } from "vitest";
import { formatSastTime, parseSearchWindow } from "../lib/time";

describe("parseSearchWindow", () => {
  it("whole day covers 00:00–23:59:59.999 SAST", () => {
    expect(parseSearchWindow("2027-01-15")).toEqual({
      earliest: "2027-01-14T22:00:00.000Z",
      latest: "2027-01-15T21:59:59.999Z",
    });
  });
  it("named time gives a ±2 h window and the target", () => {
    expect(parseSearchWindow("2027-01-15", "08:30")).toEqual({
      earliest: "2027-01-15T04:30:00.000Z",
      latest: "2027-01-15T08:30:00.000Z",
      targetTime: "2027-01-15T06:30:00.000Z",
    });
  });
  it("allows a window that crosses midnight", () => {
    const w = parseSearchWindow("2027-01-15", "00:30")!;
    expect(w.earliest).toBe("2027-01-14T20:30:00.000Z");
    expect(w.latest).toBe("2027-01-15T00:30:00.000Z");
    expect(w.targetTime).toBe("2027-01-14T22:30:00.000Z");
  });
  it("rejects bad dates and times", () => {
    expect(parseSearchWindow("2027-02-30")).toBeNull();
    expect(parseSearchWindow("15-01-2027")).toBeNull();
    expect(parseSearchWindow("2027-01-15", "24:00")).toBeNull();
    expect(parseSearchWindow("2027-01-15", "8:30")).toBeNull();
  });
});

describe("formatSastTime", () => {
  it("formats an ISO instant in Cape Town time", () => {
    expect(formatSastTime("2026-12-19T06:30:00.000Z")).toBe("08:30");
  });
});
```

- [ ] **Step 3: Run tests — expect FAIL** (`npm test` → cannot find `../lib/geo`).

- [ ] **Step 4: Implement** `lib/geo.ts` (Earth radius 6371 km; convert degrees to radians; `2R·asin(sqrt(sin²(Δφ/2) + cosφ1·cosφ2·sin²(Δλ/2)))`) and `lib/time.ts` (validate format with regex, round-trip the date to reject `2027-02-30`, build instants with explicit `+02:00`, return `.toISOString()`; format with `Intl.DateTimeFormat(..., { timeZone: "Africa/Johannesburg" })`). Also add `SearchWindow` to a new `lib/types.ts`.

- [ ] **Step 5: Run tests — expect PASS** (`npm test`), then commit:

```bash
git add -A && git commit -m "feat: add haversine and SAST time helpers"
```

---

### Task 3: Input validation

**Files:**
- Create: `lib/validation.ts`, `tests/validation.test.ts`
- Modify: `lib/types.ts` (add `NewRide`, `NewBookingInput`)

**Interfaces:**
- Produces:
  - `NewRide = { driverPhone: string; driverName: string; originId: number; destId: number; departAt: string; seatsTotal: number; note: string | null }`
  - `NewBookingInput = { riderPhone: string; riderName: string; pickupPlaceId: number; seats: number }`
  - `normalizeSAPhone(raw: unknown): string | null` — strip spaces, `-`, `(`, `)`; `+27` + 9 digits stays; `0` + 9 digits → `+27` + those 9 digits; anything else → `null`.
  - `validateCreateRide(input: unknown, placeIds: Set<number>, now?: Date): { ok: true; value: NewRide } | { ok: false; error: string }` — names trimmed 1–80 chars; phone normalized; origin/dest integers in `placeIds`, different; `departAt` parseable and strictly after `now` (default `new Date()`), returned as `toISOString()`; `seatsTotal` integer 1–4; `note` optional string trimmed to ≤300 chars, empty/absent → `null`. Error strings: `"Driver name is required"`, `"Enter a valid South African phone number"`, `"Choose a valid starting town"`, `"Choose a valid destination"`, `"Destination must differ from origin"`, `"Departure time must be in the future"`, `"Seats must be between 1 and 4"`, `"Note is too long"`.
  - `validateBookingInput(input: unknown, placeIds: Set<number>): { ok: true; value: NewBookingInput } | { ok: false; error: string }` — same name/phone rules (messages `"Rider name is required"`), `pickupPlaceId` in `placeIds` (`"Choose a valid pickup town"`), `seats` integer 1–4.

- [ ] **Step 1: Write failing tests** `tests/validation.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { normalizeSAPhone, validateBookingInput, validateCreateRide } from "../lib/validation";

const placeIds = new Set([1, 5, 12]);
const now = new Date("2026-12-18T10:00:00.000Z");
const good = {
  driverName: "Diego", driverPhone: "072 123 4567", originId: 1, destId: 12,
  departAt: "2026-12-19T08:30:00+02:00", seatsTotal: 2, note: "",
};

describe("normalizeSAPhone", () => {
  it("normalizes local and +27 formats to E.164", () => {
    expect(normalizeSAPhone("072 123 4567")).toBe("+27721234567");
    expect(normalizeSAPhone("+27 72 123 4567")).toBe("+27721234567");
    expect(normalizeSAPhone("082-555-1234")).toBe("+27825551234");
  });
  it("rejects garbage and non-strings", () => {
    expect(normalizeSAPhone("12345")).toBeNull();
    expect(normalizeSAPhone("07212345678")).toBeNull();
    expect(normalizeSAPhone(72)).toBeNull();
  });
});

describe("validateCreateRide", () => {
  it("accepts a good ride and normalizes phone, time and empty note", () => {
    const r = validateCreateRide(good, placeIds, now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.driverPhone).toBe("+27721234567");
    expect(r.value.departAt).toBe("2026-12-19T06:30:00.000Z");
    expect(r.value.note).toBeNull();
  });
  it.each([
    ["bad phone", { driverPhone: "12345" }, /phone/i],
    ["no name", { driverName: "  " }, /name/i],
    ["unknown origin", { originId: 99 }, /starting town/i],
    ["same origin and dest", { destId: 1 }, /differ/i],
    ["past departure", { departAt: "2026-12-18T09:00:00+02:00" }, /future/i],
    ["seats too many", { seatsTotal: 5 }, /seats/i],
    ["seats not integer", { seatsTotal: 1.5 }, /seats/i],
    ["long note", { note: "x".repeat(301) }, /note/i],
  ])("rejects %s", (_label, patch, pattern) => {
    const r = validateCreateRide({ ...good, ...patch }, placeIds, now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(pattern);
  });
});

describe("validateBookingInput", () => {
  it("accepts a good booking and normalizes the phone", () => {
    const r = validateBookingInput({ riderName: "Thandi", riderPhone: "082 555 1234", pickupPlaceId: 5, seats: 1 }, placeIds);
    expect(r).toEqual({ ok: true, value: { riderName: "Thandi", riderPhone: "+27825551234", pickupPlaceId: 5, seats: 1 } });
  });
  it("rejects unknown pickup and zero seats", () => {
    expect(validateBookingInput({ riderName: "T", riderPhone: "0825551234", pickupPlaceId: 7, seats: 1 }, placeIds).ok).toBe(false);
    expect(validateBookingInput({ riderName: "T", riderPhone: "0825551234", pickupPlaceId: 5, seats: 0 }, placeIds).ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**, then implement `lib/validation.ts` (small helper functions, no regex-only date trust: reuse `Date.parse` for `departAt`), re-run → **PASS**, commit: `feat: add ride and booking input validation`.

---

### Task 4: Places, SQLite schema, db handle

**Files:**
- Create: `lib/places.ts`, `lib/db.ts`, `tests/db.test.ts`
- Modify: `lib/types.ts` (add `Place`)

**Interfaces:**
- Produces:
  - `Place = { id: number; name: string; lat: number; lng: number }`
  - `SEED_PLACES: Place[]` — ids: 1 Cape Town CBD (-33.9249, 18.4241), 2 Bellville (-33.9022, 18.6291), 3 Somerset West (-34.0757, 18.8485), 4 Stellenbosch (-33.9321, 18.8602), 5 Paarl (-33.7342, 18.9623), 6 Malmesbury (-33.4592, 18.7261), 7 Worcester (-33.6465, 19.4485), 8 Hermanus (-34.4187, 19.2345), 9 Caledon (-34.2299, 19.4266), 10 Swellendam (-34.0227, 20.4417), 11 Mossel Bay (-34.1831, 22.1460), 12 George (-33.9630, 22.4617), 13 Knysna (-34.0351, 23.0465), 14 Oudtshoorn (-33.5907, 22.2092)
  - `seedPlaces(db: DatabaseSync): void` — idempotent upsert of `SEED_PLACES` (`INSERT ... ON CONFLICT(id) DO UPDATE`).
  - `openDb(path?: string): DatabaseSync` — default `process.env.DATABASE_PATH ?? "data/rideline.db"`; create parent dir unless `:memory:`; `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`; run schema (`CREATE TABLE IF NOT EXISTS`).
  - `getDb(): DatabaseSync` — singleton cached on `globalThis.__ridelineDb` (survives Next dev HMR).
  - Schema (exactly these columns):

```sql
places   (id INTEGER PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL)
rides    (id INTEGER PRIMARY KEY AUTOINCREMENT, driver_phone TEXT NOT NULL,
          driver_name TEXT NOT NULL, origin_id INTEGER NOT NULL REFERENCES places(id),
          dest_id INTEGER NOT NULL REFERENCES places(id), depart_at TEXT NOT NULL,
          seats_total INTEGER NOT NULL CHECK (seats_total BETWEEN 1 AND 4),
          seats_left INTEGER NOT NULL CHECK (seats_left >= 0 AND seats_left <= seats_total),
          note TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','full')),
          is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)
bookings (id INTEGER PRIMARY KEY AUTOINCREMENT,
          ride_id INTEGER NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
          rider_phone TEXT NOT NULL, rider_name TEXT NOT NULL,
          pickup_place_id INTEGER NOT NULL REFERENCES places(id),
          seats INTEGER NOT NULL CHECK (seats >= 1),
          status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked')),
          created_at TEXT NOT NULL)
```

- [ ] **Step 1: Write failing tests** `tests/db.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { openDb } from "../lib/db";
import { SEED_PLACES, seedPlaces } from "../lib/places";

describe("openDb", () => {
  it("creates the three tables in a fresh database", () => {
    const db = openDb(":memory:");
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => (r as { name: string }).name);
    expect(tables).toEqual(["bookings", "places", "rides"]);
  });
  it("seedPlaces is idempotent and loads 14 towns", () => {
    const db = openDb(":memory:");
    seedPlaces(db);
    seedPlaces(db);
    const n = (db.prepare("SELECT COUNT(*) AS n FROM places").get() as { n: number }).n;
    expect(n).toBe(14);
    expect(SEED_PLACES).toHaveLength(14);
  });
});
```

- [ ] **Step 2: Run — FAIL.** Implement `lib/places.ts` + `lib/db.ts` (cast query rows through small row types; if TS cannot find `node:sqlite`, run `npm i -D @types/node@latest`). Run — **PASS.** Commit: `feat: add SQLite schema and seed places`.

---

### Task 5: Rides repository — create, get, list

**Files:**
- Create: `lib/rides.ts`, `tests/rides.test.ts`
- Modify: `lib/types.ts` (add `Ride`, `Booking`)

**Interfaces:**
- Produces:
  - `Ride = { id: number; driverPhone: string; driverName: string; originId: number; destId: number; departAt: string; seatsTotal: number; seatsLeft: number; note: string | null; status: "active" | "full"; isDemo: boolean; createdAt: string }`
  - `Booking = { id: number; rideId: number; riderPhone: string; riderName: string; pickupPlaceId: number; seats: number; status: "booked"; createdAt: string }`
  - `getPlacesMap(db: DatabaseSync): Map<number, Place>`
  - `createRide(db: DatabaseSync, input: NewRide, opts?: { isDemo?: boolean }): Ride` — `seatsLeft = seatsTotal`, `status = "active"`, `createdAt = new Date().toISOString()`; returns the stored row (snake_case columns mapped to camelCase).
  - `getRide(db: DatabaseSync, id: number): Ride | null`
  - `listRides(db: DatabaseSync): Ride[]` — `ORDER BY depart_at, id`.

- [ ] **Step 1: Write failing tests** `tests/rides.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "../lib/db";
import { seedPlaces } from "../lib/places";
import { createRide, getRide, listRides } from "../lib/rides";

let db: DatabaseSync;
beforeEach(() => { db = openDb(":memory:"); seedPlaces(db); });

const input = { driverName: "Diego", driverPhone: "+27820000001", originId: 1, destId: 12, departAt: "2026-12-19T06:30:00.000Z", seatsTotal: 2, note: "Foreshore pickup" };

describe("rides repo", () => {
  it("creates and reads back a ride as active, non-demo, full seats", () => {
    const ride = createRide(db, input);
    expect(ride).toMatchObject({ ...input, seatsLeft: 2, status: "active", isDemo: false });
    expect(ride.id).toBeGreaterThan(0);
    expect(getRide(db, ride.id)).toEqual(ride);
    expect(getRide(db, 9999)).toBeNull();
  });
  it("marks a demo ride and lists by departure time", () => {
    const late = createRide(db, { ...input, departAt: "2026-12-19T15:00:00.000Z" });
    const early = createRide(db, input, { isDemo: true });
    expect(early.isDemo).toBe(true);
    expect(listRides(db).map((r) => r.id)).toEqual([early.id, late.id]);
  });
});
```

- [ ] **Step 2: Run — FAIL.** Implement `lib/rides.ts` (row mapper `toRide(row)`; prepared statements; `Number(row.is_demo) === 1`). Run — **PASS.** Commit: `feat: add rides repository (create, get, list)`.

---

### Task 6: Demo rides + seed/reseed scripts

**Files:**
- Create: `lib/demo.ts`, `scripts/seed.ts`, `scripts/reseed-demo.ts`, `tests/demo.test.ts`
- Modify: `package.json` (`"seed": "tsx scripts/seed.ts"`, `"reseed": "tsx scripts/reseed-demo.ts"`)

**Interfaces:**
- Produces: `reseedDemo(db: DatabaseSync, now?: Date): void` — deletes only `is_demo = 1` rides and their bookings, then re-creates the six demo rides dated relative to `now` (SAST date): tomorrow → Diego (1→12, 08:30, 2 seats, note "Leaving from the foreshore — fuel split"), Nomsa (1→13, 08:30, 3 seats, "Via George, coffee stop in Mossel Bay"), Sipho (4→7, 07:30, 1 seat, no note), Anele (2→5, 17:00, 3 seats, "After work"), Johan (5→14, 06:30, 2 seats, "Via Worcester"); day after tomorrow → Lerato (1→4, 18:00, 2 seats, no note). Phones `+27820000001` … `+27820000006`. Non-demo rides and their bookings must survive.

- [ ] **Step 1: Write failing tests** `tests/demo.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "../lib/db";
import { seedPlaces } from "../lib/places";
import { createRide, getRide, listRides } from "../lib/rides";
import { reseedDemo } from "../lib/demo";

let db: DatabaseSync;
beforeEach(() => { db = openDb(":memory:"); seedPlaces(db); });

const friday = new Date("2026-12-18T10:00:00.000Z");

describe("reseedDemo", () => {
  it("creates six demo rides dated from today (SAST)", () => {
    reseedDemo(db, friday);
    const rides = listRides(db);
    expect(rides).toHaveLength(6);
    expect(rides.every((r) => r.isDemo)).toBe(true);
    expect(rides[0].departAt).toBe("2026-12-19T04:30:00.000Z"); // Johan 06:30 SAST
    expect(rides[5].departAt).toBe("2026-12-20T16:00:00.000Z");  // Lerato 18:00 SAST
  });
  it("resets demo rides and keeps user rides + bookings", () => {
    reseedDemo(db, friday);
    const user = createRide(db, { driverName: "Real", driverPhone: "+27831112222", originId: 1, destId: 12, departAt: "2026-12-19T06:30:00.000Z", seatsTotal: 2, note: null });
    db.prepare("INSERT INTO bookings (ride_id, rider_phone, rider_name, pickup_place_id, seats, status, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(user.id, "+27835556666", "Rider", 5, 1, "booked", friday.toISOString());
    reseedDemo(db, new Date("2026-12-19T10:00:00.000Z"));
    const rides = listRides(db);
    expect(rides.filter((r) => r.isDemo)).toHaveLength(6);
    expect(getRide(db, user.id)).not.toBeNull();
    expect((db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE ride_id = ?").get(user.id) as { n: number }).n).toBe(1);
    expect(rides.some((r) => r.isDemo && r.departAt.startsWith("2026-12-20T04:30"))).toBe(true);
  });
});
```

- [ ] **Step 2: Run — FAIL.** Implement `lib/demo.ts` (compute SAST date with `Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(now)`, add days via UTC arithmetic, build `departAt = new Date(`${date}T${hhmm}:00+02:00`).toISOString()`, call `createRide(db, ..., { isDemo: true })`) and the two scripts (`openDb()` → `seedPlaces`/`reseedDemo` → `console.log` counts → `db.close()`). Run tests — **PASS**; run `npm run seed` and `npm run reseed` — Expected: print counts without error. Commit: `feat: add demo ride seeding and reseed script`.

---

### Task 7: Matching — rankRides

**Files:**
- Create: `lib/matching.ts`, `tests/matching.test.ts`
- Modify: `lib/types.ts` (add `RankedRide = { ride: Ride; detourKm: number; timeFitHours: number; score: number; reason: string }`)

**Interfaces:**
- Consumes: `haversineKm`; `formatSastTime`; `SearchWindow`; `Place`; `Ride`.
- Produces: `rankRides(rides: Ride[], places: Map<number, Place>, origin: Place, destination: Place, window: SearchWindow): RankedRide[]`

Rules (spec + this plan's fix): keep `status === "active"` and `seatsLeft ≥ 1`; `earliest ≤ departAt ≤ latest` (compare `Date.parse`); with `A = ride origin, B = ride dest, O = rider origin, D = rider dest` require **`d(A,O) < d(A,D) ≤ d(A,B)`**; `detourKm = d(A,O) + d(O,D) + d(D,B) − d(A,B)`; `timeFitHours = targetTime ? |departAt − targetTime| / 3600000 : 0`; `score = detourKm + 15 × timeFitHours`; sort by `score` asc, then `departAt` asc, then `seatsLeft` desc; top 5. Reason string: `"Leaves ${A.name} at ${formatSastTime(departAt)}; ${Math.round(detourKm)} km detour"` + (targetTime ? `"; ${timeFitHours.toFixed(1)} h from your time"` : "").

- [ ] **Step 1: Write failing tests** `tests/matching.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { rankRides } from "../lib/matching";
import { SEED_PLACES } from "../lib/places";
import type { Place, Ride, SearchWindow } from "../lib/types";

const places = new Map<number, Place>(SEED_PLACES.map((p) => [p.id, p]));
const p = (id: number) => places.get(id)!;
function ride(over: Partial<Ride>): Ride {
  return { id: 1, driverPhone: "+27820000001", driverName: "D", originId: 1, destId: 12,
    departAt: "2026-12-19T06:30:00.000Z", seatsTotal: 2, seatsLeft: 2, note: null,
    status: "active", isDemo: false, createdAt: "2026-12-18T00:00:00.000Z", ...over };
}
// 2026-12-19 SAST, named target 08:30
const named: SearchWindow = { earliest: "2026-12-19T04:30:00.000Z", latest: "2026-12-19T08:30:00.000Z", targetTime: "2026-12-19T06:30:00.000Z" };
const wholeDay: SearchWindow = { earliest: "2026-12-18T22:00:00.000Z", latest: "2026-12-19T21:59:59.999Z" };

describe("rankRides", () => {
  it("exact route match scores 0 and explains itself", () => {
    const [m] = rankRides([ride({})], places, p(1), p(12), named);
    expect(m.detourKm).toBeCloseTo(0, 5);
    expect(m.timeFitHours).toBe(0);
    expect(m.score).toBeCloseTo(0, 5);
    expect(m.reason).toContain("Leaves Cape Town CBD at 08:30");
    expect(m.reason).toContain("0 km detour");
  });
  it("Paarl→George ranks the CT→George ride ahead of the CT→Knysna ride", () => {
    const george = ride({ id: 1, destId: 12, seatsTotal: 2 });
    const knysna = ride({ id: 2, destId: 13, seatsTotal: 3 });
    const res = rankRides([knysna, george], places, p(5), p(12), named);
    expect(res.map((r) => r.ride.id)).toEqual([1, 2]);
    expect(res[0].detourKm).toBeLessThan(7);
    expect(res[0].detourKm).toBeLessThan(res[1].detourKm);
  });
  it("rejects a ride that ends before the rider's destination", () => {
    const paarl = ride({ destId: 5 }); // Cape Town → Paarl, ride never reaches George
    expect(rankRides([paarl], places, p(1), p(12), named)).toEqual([]);
  });
  it("rejects going backwards (destination before pickup)", () => {
    expect(rankRides([ride({})], places, p(12), p(5), named)).toEqual([]);
  });
  it("whole-day request scores time fit 0 and keeps only that day", () => {
    const today = ride({ id: 1, departAt: "2026-12-19T06:30:00.000Z" });
    const nextDay = ride({ id: 2, departAt: "2026-12-20T06:30:00.000Z" });
    const res = rankRides([today, nextDay], places, p(1), p(12), wholeDay);
    expect(res).toHaveLength(1);
    expect(res[0].ride.id).toBe(1);
    expect(res[0].timeFitHours).toBe(0);
    expect(res[0].score).toBeCloseTo(res[0].detourKm, 5);
  });
  it("named time: ±2 h filter and |depart − target| in hours", () => {
    const onTime = ride({ id: 1, departAt: "2026-12-19T06:30:00.000Z" });
    const hourLate = ride({ id: 2, departAt: "2026-12-19T07:30:00.000Z" });
    const tooLate = ride({ id: 3, departAt: "2026-12-19T09:00:00.000Z" });
    const res = rankRides([onTime, hourLate, tooLate], places, p(1), p(12), named);
    expect(res.map((r) => r.ride.id)).toEqual([1, 2]);
    expect(res[1].timeFitHours).toBe(1);
    expect(res[1].score).toBeCloseTo(15, 5);
    expect(res[1].reason).toContain("1.0 h from your time");
  });
  it("skips full runs and seats_left 0", () => {
    expect(rankRides([ride({ status: "full", seatsLeft: 0 })], places, p(1), p(12), named)).toEqual([]);
    expect(rankRides([ride({ seatsLeft: 0 })], places, p(1), p(12), named)).toEqual([]);
  });
  it("returns top 5, earlier departure first on ties, then more seats", () => {
    const rides = Array.from({ length: 6 }, (_, i) => ride({ id: i + 1, departAt: `2026-12-19T0${i}:30:00.000Z` })); // 06:30–11:30 UTC... only first 2 in named window; use wholeDay
    const res = rankRides(rides, places, p(1), p(12), wholeDay);
    expect(res.map((r) => r.ride.id)).toEqual([1, 2, 3, 4, 5]);
    const tie = rankRides([ride({ id: 1, seatsLeft: 2 }), ride({ id: 2, seatsLeft: 4 })], places, p(1), p(12), wholeDay);
    expect(tie.map((r) => r.ride.id)).toEqual([2, 1]);
  });
});
```

- [ ] **Step 2: Run — FAIL.** Implement `lib/matching.ts`. Run — **PASS.** Commit: `feat: rank rides by detour and time fit`.

---

### Task 8: searchRides + transactional bookSeat

**Files:**
- Modify: `lib/rides.ts`, `tests/bookings.test.ts`
- Create: `tests/search.test.ts`

**Interfaces:**
- Produces:
  - `searchRides(db: DatabaseSync, originId: number, destId: number, window: SearchWindow): RankedRide[]` — loads places map + `listRides`, calls `rankRides` with the two `Place`s; unknown origin/dest → `[]`.
  - `BookSeatResult = { ok: true; booking: Booking; ride: Ride } | { ok: false; code: "not_found" | "full" | "invalid_pickup"; error: string }`
  - `bookSeat(db: DatabaseSync, rideId: number, input: NewBookingInput, now?: Date): BookSeatResult` — inside `BEGIN IMMEDIATE … COMMIT` (ROLLBACK on failure): ride missing → `not_found` (`"Ride not found"`); `status !== "active"` or `seatsLeft < input.seats` → `full` (`"This ride is full"` or `"Only N seat(s) left"`); pickup missing from places or `!(d(A,pickup) < d(A,B))` → `invalid_pickup` (`"Pickup must be on the way to ${B.name}"`); else insert booking with `created_at = now.toISOString()`, decrement `seats_left`, set `status = 'full'` when it reaches 0, return the fresh booking + ride. Any thrown error rolls back and rethrows.
  - `listRides` etc. unchanged.

- [ ] **Step 1: Write failing tests** `tests/search.test.ts` (use real seed places + `createRide`): search CT (1) → George (12) on the demo-like ride returns it as `matches[0]`; search `5 → 12` finds the CT→George ride; unknown dest id 99 → `[]`; empty db → `[]`.

- [ ] **Step 2: Write failing tests** `tests/bookings.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "../lib/db";
import { seedPlaces } from "../lib/places";
import { bookSeat, createRide, getRide } from "../lib/rides";

let db: DatabaseSync;
let rideId: number;
beforeEach(() => {
  db = openDb(":memory:");
  seedPlaces(db);
  rideId = createRide(db, { driverName: "Diego", driverPhone: "+27820000001", originId: 1, destId: 12, departAt: "2026-12-19T06:30:00.000Z", seatsTotal: 2, note: null }).id;
});
const thandi = { riderName: "Thandi", riderPhone: "+27825551234", pickupPlaceId: 5, seats: 1 };

describe("bookSeat", () => {
  it("books a seat from Paarl and decrements seats_left", () => {
    const res = bookSeat(db, rideId, thandi);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.booking).toMatchObject({ rideId, pickupPlaceId: 5, seats: 1, status: "booked" });
    expect(res.ride.seatsLeft).toBe(1);
    expect(res.ride.status).toBe("active");
    expect(getRide(db, rideId)!.seatsLeft).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM bookings").get() as { n: number }).n).toBe(1);
  });
  it("fills the ride on the last seat and rejects the next booking with 409-style full", () => {
    expect(bookSeat(db, rideId, { ...thandi, seats: 2 }).ok).toBe(true);
    const after = getRide(db, rideId)!;
    expect(after.seatsLeft).toBe(0);
    expect(after.status).toBe("full");
    const res = bookSeat(db, rideId, thandi);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("full");
    expect(getRide(db, rideId)!.seatsLeft).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM bookings").get() as { n: number }).n).toBe(1);
  });
  it("rejects asking for more seats than are left without overselling", () => {
    bookSeat(db, rideId, thandi);
    const res = bookSeat(db, rideId, { ...thandi, seats: 2 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("full");
    expect(getRide(db, rideId)!.seatsLeft).toBe(1);
  });
  it("rejects pickup at or past the ride destination", () => {
    for (const pickupPlaceId of [12, 13]) {
      const res = bookSeat(db, rideId, { ...thandi, pickupPlaceId });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe("invalid_pickup");
    }
    expect(bookSeat(db, rideId, { ...thandi, pickupPlaceId: 1 }).ok).toBe(true); // boarding at origin is fine
  });
  it("returns not_found for a missing ride", () => {
    const res = bookSeat(db, 9999, thandi);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});
```

- [ ] **Step 3: Run — FAIL.** Implement `searchRides` and `bookSeat` in `lib/rides.ts`. Run — **PASS.** Commit: `feat: add ride search and transactional seat booking`.

---

### Task 9: API route handlers

**Files:**
- Create: `app/api/rides/route.ts`, `app/api/rides/[id]/route.ts`, `app/api/rides/[id]/bookings/route.ts`

**Interfaces:**
- Produces (all JSON; errors `{ "error": string }`):
  - `POST /api/rides` — body validated via `validateCreateRide`; 201 `{ ride }`; 400 malformed JSON / validation.
  - `GET /api/rides` — no `from`/`to` params → 200 `{ rides }` (`listRides`). With `from`, `to`, `date` (+ optional `time`): ids must be integers 1..; both places exist and differ; `parseSearchWindow(date, time || undefined)` non-null → 200 `{ matches }`; else 400.
  - `GET /api/rides/[id]` — 200 `{ ride }`; 404.
  - `POST /api/rides/[id]/bookings` — `validateBookingInput` then `bookSeat`; 201 `{ booking, ride }`; `not_found` → 404, `full` → 409, `invalid_pickup` → 400, all with `{ error }`.
  - Route handlers are thin wrappers: parse → call `lib/` → map result to status. Unexpected exceptions: `console.error` + 500 `{ error: "Something went wrong" }`. `params` is a Promise (`const { id } = await params;`); non-numeric id → 400 (detail: 404 is also fine — pick 404 with `{ error: "Ride not found" }`).

- [ ] **Step 1: Implement the three route files** (each ~25–45 lines).
- [ ] **Step 2: Verify with the dev server** — `npm run seed && npm run dev` (second terminal):

```bash
curl -s localhost:3000/api/rides | head -c 200                      # seeded rides
curl -s -X POST localhost:3000/api/rides -H 'content-type: application/json' \
  -d '{"driverName":"T","driverPhone":"12345","originId":1,"destId":12,"departAt":"2030-01-01T08:30:00+02:00","seatsTotal":2}' -w '\n%{http_code}\n'  # 400 phone
curl -s localhost:3000/api/rides/9999 -w '\n%{http_code}\n'         # 404
curl -s -X POST localhost:3000/api/rides -H 'content-type: application/json' -d '{bad json' -w '\n%{http_code}\n'   # 400
```
Expected: 200 list, 400 bad phone, 404 unknown ride, 400 bad JSON. Commit: `feat: expose rides and bookings API`.

---

### Task 10: Layout + board page + map

**Files:**
- Modify: `app/layout.tsx`, `app/globals.css` (only if needed), `app/page.tsx`
- Create: `components/MapView.tsx`, `app/loading.tsx` (optional)

**Interfaces:**
- Consumes: `getDb`, `listRides`, `getPlacesMap`, `formatSastDateTime`, `formatSastTime`, `haversineKm` (not here), `SEED_PLACES`/places names.
- Produces: `components/MapView.tsx` — `"use client"; export type MapRoute = { id: number; points: [number, number][]; label: string; highlight?: boolean }; export default function MapView({ routes }: { routes: MapRoute[] })`. Imports `"leaflet/dist/leaflet.css"`, creates the map inside `useEffect` with `const L = await import("leaflet")` (never top-level `import L from "leaflet"` — it touches `window`), OSM tiles `https://tile.openstreetmap.org/{z}/{x}/{y}.png` with attribution `© OpenStreetMap contributors`, draws each route as a polyline (blue when `highlight`, slate otherwise, weight 4) + circleMarkers for the points + tooltip label, `fitBounds` when there is at least one route, cleanup removes the map. Div: `className="h-80 w-full rounded-xl border"`.

- [ ] **Step 1:** Write `MapView.tsx` as above.
- [ ] **Step 2:** Write `app/layout.tsx` (metadata `title: "RideLine"`, `description: "Cape Town intercity lifts"`, simple header nav: `RideLine` link `/`, links `/post` "Post a ride", `/search` "Find a ride"; `<html lang="en">`; body classes) and `app/page.tsx`:
  - `export const dynamic = "force-dynamic";`
  - server component: `const db = getDb(); const places = getPlacesMap(db); const rides = listRides(db);`
  - `<MapView routes={...} />` from rides (points `[[A.lat, A.lng], [B.lat, B.lng]]`, label `${A.name} → ${B.name}`)
  - ride cards, each linking to `/ride/${ride.id}`: route, `formatSastDateTime(departAt)`, `${seatsLeft} of ${seatsTotal} seats left`, driver name; show `status === "full"` as "Full".
  - empty state: "No rides yet. Post the first one." with a link to `/post`.
  - Replace the create-next-app boilerplate page entirely.
- [ ] **Step 3: Verify** — `npm run lint && npm run build` pass; `npm run dev` → `/` shows seeded rides, map tiles load, clicking a ride opens `/ride/[id]` (page arrives in Task 13), empty DB (`DATABASE_PATH=/tmp/rideline-empty.db npm run dev`) shows the empty state with no crash. Commit: `feat: add rides board page with map`.

---

### Task 11: Post a ride page

**Files:**
- Create: `app/post/page.tsx`, `components/PostRideForm.tsx`

**Interfaces:**
- Consumes: `POST /api/rides` contract (`{ driverName, driverPhone, originId, destId, departAt, seatsTotal, note }` → 201 `{ ride }` | 400 `{ error }`).
- Produces: `<PostRideForm places={Place[]} />` client component. Fields: driver name, phone (`tel`), origin `<select name="originId">`, destination `<select name="destId">`, date (`type="date"`, default tomorrow SAST via `Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(Date.now() + 86_400_000))`), time (`type="time"`, default `08:30`), seats `<select>` 1–4, note `<textarea>`. On submit: `departAt = new Date(`${date}T${time}:00+02:00`).toISOString()`, POST JSON; 201 → `router.push(`/ride/${data.ride.id}`)`; otherwise show `data.error ?? "Could not post ride"` in `<p role="alert">`; button disabled while pending ("Posting…"). No client-side secret.

- [ ] **Step 1:** Write `app/post/page.tsx` (`export const dynamic = "force-dynamic";`, load `getPlacesMap(getDb())`, pass sorted places, heading "Post a ride") and `components/PostRideForm.tsx`.
- [ ] **Step 2: Verify** — `npm run lint && npm run build`; manual: submit with bad phone → visible red error; fix phone → redirected to `/ride/[id]`; ride appears on `/`. Commit: `feat: add post a ride page`.

---

### Task 12: Search page with ranked results + map

**Files:**
- Modify/Create: `app/search/page.tsx` (no separate client component — plain GET `<form method="get" action="/search">`)

**Interfaces:**
- Consumes: `parseSearchWindow`, `searchRides`, `getPlacesMap`, `listRides`, `formatSastDateTime`, `formatSastTime`.
- Produces: page reading `searchParams: Promise<{ from?: string; to?: string; date?: string; time?: string }>`; `export const dynamic = "force-dynamic";`
  - GET form: `from` select, `to` select, `date` (type=date, required), `time` (type=time, optional) — button "Search".
  - When `from`, `to`, `date` are all present: validate ids exist & differ, `parseSearchWindow(date, time || undefined)`; invalid → `role="alert"` message. Valid → `const matches = searchRides(db, fromId, toId, window)`.
  - Results: if `matches.length === 0` → "No rides match. Try a wider time or another day." Else cards (a `<ul>`): link to `/ride/${ride.id}?pickup=${fromId}`; show route, `Leaves ${A.name} at ${formatSastTime(departAt)}`, the `reason`, `${seatsLeft} of ${seatsTotal} seats left`.
  - `<MapView routes={...} />` with only the match routes, `highlight: true`.
  - No search yet: show the form + "Pick a start, destination and date."

- [ ] **Step 1:** Implement `app/search/page.tsx`.
- [ ] **Step 2: Verify** — `npm run lint && npm run build`; manual: search Cape Town CBD → George, tomorrow, 08:30 → Diego's ride ranks first with the reason; search Paarl → George → Diego + Nomsa listed, Diego first; search a nowhere route → empty-state message. Commit: `feat: add ride search page with ranked results`.

---

### Task 13: Ride detail + booking form

**Files:**
- Create: `app/ride/[id]/page.tsx`, `components/BookForm.tsx`

**Interfaces:**
- Consumes: `getRide`, `getPlacesMap`, `haversineKm` (not here), `bookSeat` via `POST /api/rides/[id]/bookings` (`{ riderName, riderPhone, pickupPlaceId, seats }` → 201 `{ booking, ride }` | 400/404/409 `{ error }`).
- Produces: `app/ride/[id]/page.tsx` — `export const dynamic = "force-dynamic";`; `params: Promise<{ id: string }>`, `searchParams: Promise<{ pickup?: string }>`; invalid/missing ride → `notFound()`; show driver, route, `formatSastDateTime`, seats `seatsLeft` of `seatsTotal`, note, `<MapView routes={[one route]} />`; pickup default = `pickup` query param if it is a real place id, else the ride's origin. If `seatsLeft > 0` render `<BookForm rideId places defaultPickupId seatsLeft />`, else "This ride is full.".
  `components/BookForm.tsx` (client): name, phone, pickup `<select>` (default = `defaultPickupId`), seats `<select>` 1..`Math.min(4, seatsLeft)`; submit → POST; 201 → show confirmation `<p role="status">Booked {seats} seat(s) for {riderName} — pickup at {pickupName}.</p>` and `router.refresh()`; error → `<p role="alert">{error}</p>` and if status is 409 also `router.refresh()`; pending state disables the button.

- [ ] **Step 1:** Implement both files.
- [ ] **Step 2: Verify (the Stage 1 demo path)** — `npm run lint && npm run build`; manual: `/search` → click Diego's ride (pickup=Paarl carried) → book as Thandi, phone `082 555 1234`, 1 seat → confirmation appears, seats left drops 2 → 1 after refresh; reload `/ride/[id]` → still 1; second booking for 2 seats → visible error, seats unchanged. Commit: `feat: add ride detail page and booking form`.

---

### Task 14: Smoke script + README quickstart

**Files:**
- Create: `scripts/smoke.mjs`, `README.md`
- Modify: `package.json` (`"smoke": "node scripts/smoke.mjs"`)

**Interfaces:**
- Produces: `scripts/smoke.mjs` — plain ESM, global `fetch`, `BASE_URL = process.env.BASE_URL ?? "http://localhost:3000"`; `assert(cond, msg)` exits non-zero. Flow: `day` = SAST date 3 days ahead via `Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(Date.now() + 3 * 86_400_000))` (avoids the demo rides, so repeat runs don't crowd the search); POST a ride `{ driverName: "Smoke Driver", driverPhone: "072 123 4567", originId: 1, destId: 12, departAt: day + "T12:00:00+02:00", seatsTotal: 2 }` → 201, `driverPhone === "+27721234567"`; GET `/api/rides?from=1&to=12&date=${day}&time=12:00` → 200 and matches include the id; POST booking `{ riderName: "Smoke Rider", riderPhone: "082 555 1234", pickupPlaceId: 5, seats: 2 }` → 201, `ride.seatsLeft === 0`, `ride.status === "full"`; POST another booking → 409; GET `/api/rides/${id}` → `seatsLeft === 0`; print one `PASS` line per check + final `SMOKE PASS`; leave the smoke ride in the DB and log its id.

- [ ] **Step 1:** Implement `scripts/smoke.mjs` and a short `README.md` (what RideLine is in 2 lines; stack; `npm install` → `npm run seed` → `npm run dev`; `npm test`; `npm run smoke` with the dev server running; env `DATABASE_PATH`).
- [ ] **Step 2: Verify** — with `npm run dev` running: `npm run smoke` → `SMOKE PASS`. Then fresh-DB run: stop server, `DATABASE_PATH=/tmp/rideline-check.db npm run seed` then start with same env? (optional). `npm test && npm run lint && npm run build` all green. Commit: `chore: add smoke test script and README quickstart`.

---

## Stage 1 done when

`npm run seed && npm run dev` → post a ride at `/post` → find it at `/search` → book a seat at `/ride/[id]` (pickup carried from search) → seats decrement, reload persists → `npm run smoke` prints `SMOKE PASS`.
