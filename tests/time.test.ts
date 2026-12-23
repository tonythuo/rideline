import { expect, test } from "vitest"
import { formatSastTime, formatSastDateTime, parseSearchWindow } from "../lib/time"

test("Determines search window of 2027-01-15 to be equal to Full day from 2027-01-14T22:00:00.000Z", () => {
  expect(parseSearchWindow("2027-01-15")).toStrictEqual({ earliest: "2027-01-14T22:00:00.000Z", latest: "2027-01-15T21:59:59.999Z", })
})

test("Determines search window of 2027-01-15 at 08:30 to be equal to 2027-01-15T06:30:00.000Z += 2 hours", () => {
  expect(parseSearchWindow("2027-01-15", "08:30")).toStrictEqual({ earliest: "2027-01-15T04:30:00.000Z", latest: "2027-01-15T08:30:00.000Z", targetTime: "2027-01-15T06:30:00.000Z" })
})

test("Determines search window of 2027-01-15 at 00:30 to be equal to 2027-01-14T22:30:00.000Z += 2 hours", () => {
  expect(parseSearchWindow("2027-01-15", "00:30")).toStrictEqual({ earliest: "2027-01-14T20:30:00.000Z", latest: "2027-01-15T00:30:00.000Z", targetTime: "2027-01-14T22:30:00.000Z" })
})

test("Determines search window of 2027-02-30 at 08:00 to be equal to null", () => {
  expect(parseSearchWindow("2027-02-30", "08:00")).toBeNull()
})

test("Determines search window of 2027/02/28 at 08:00 to be equal to null", () => {
  expect(parseSearchWindow("2027/02/28", "08:00")).toBeNull()
})

test("Determines search window of 2027-02-28 at 8:00 to be equal to null", () => {
  expect(parseSearchWindow("2027-02-28", "8:00")).toBeNull()
})

test("Determines search window of 2027-02-28 at 24:00 to be equal to null", () => {
  expect(parseSearchWindow("2027-02-28", "24:00")).toBeNull()
})

test("Formats UTC time of 2026-12-19T06:30Z to be 08:30", () => {
  expect(formatSastTime("2026-12-19T06:30Z")).toBe("08:30")
})

test("Formats UTC date of 2026-12-19T06:30Z contain 19 Dec and 08:30", () => {
  const sastDateTime = formatSastDateTime("2026-12-19T06:30Z")
  expect(sastDateTime).toContain("19 Dec")
  expect(sastDateTime).toContain("08:30")
})

