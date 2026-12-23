import { expect, test } from "vitest"
import { haversineKm } from "../lib/geo"

const capeTownCbd = { lat: -33.9249, lng: 18.4241 }
const paarl = { lat: -33.7342, lng: 18.9623 }
const george = { lat: -33.9630, lng: 22.4617 }


test("Calculates distance between Cape Town CBD and itself to be 0km", () => {
  expect(haversineKm(capeTownCbd, capeTownCbd)).toBe(0)
})

test("Calculates distance between Cape Town CBD and George to be in range 360-385km", () => {
  const distance = haversineKm(capeTownCbd, george)
  expect(distance).toBeLessThanOrEqual(385)
  expect(distance).toBeGreaterThanOrEqual(360)
})

test("Calculates distance between Cape Town CBD and Paarl to be in range 48-60km", () => {
  const distance = haversineKm(capeTownCbd, paarl)
  expect(distance).toBeLessThanOrEqual(60)
  expect(distance).toBeGreaterThanOrEqual(48)
})

