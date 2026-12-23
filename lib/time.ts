import { SearchWindow } from "./types"

const sastTimeFormat = Intl.DateTimeFormat("en-ZA", {
  hour: "numeric",
  minute: "numeric",
  timeZone: "Africa/Johannesburg"
})

const sastDateTimeFormat = Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "numeric",
  timeZone: "Africa/Johannesburg"
})

export function formatSastTime(iso: string): string {
  const date: Date = new Date(iso)
  return sastTimeFormat.format(date)
}
export function formatSastDateTime(iso: string): string {
  const date = new Date(iso)
  return sastDateTimeFormat.format(date)
}

export function parseSearchWindow(date: string, time?: string): SearchWindow | null {
  const dateFormat = /^\d{4}-\d{2}-\d{2}$/
  const timeFormat = /^\d{2}:\d{2}$/
  try {
    if (!dateFormat.test(date)) {
      throw new Error("Invalid date format")
    }
    const dateTime: Date = new Date(`${date}${time == null ? "" : "T" + time}Z`)
    const dateTimeString = dateTime.toISOString();
    const dateString = dateTimeString.substring(0, dateTimeString.indexOf("T"));
    if (dateString !== date) {
      throw new Error("Invalid date")
    }
    if (time) {
      if (!timeFormat.test(time)) {
        throw new Error("Invalid time format")
      }
      const hours: string = time.substring(0, time.indexOf(":"));
      if (hours === "24") {
        throw new Error("Invalid time")
      }
      dateTime.setUTCHours(dateTime.getUTCHours() - 2)
      const targetTime: string = dateTime.toISOString()
      dateTime.setUTCHours(dateTime.getUTCHours() - 2)
      const earliest: string = dateTime.toISOString()
      dateTime.setUTCHours(dateTime.getUTCHours() + 4)
      const latest: string = dateTime.toISOString()
      return {
        earliest,
        latest,
        targetTime
      }
    }
    else {
      dateTime.setUTCHours(dateTime.getUTCHours() - 2)
      const earliest = dateTime.toISOString()
      dateTime.setUTCDate(dateTime.getUTCDate() + 1)
      dateTime.setUTCMilliseconds(dateTime.getUTCMilliseconds() - 1)
      return {
        earliest,
        latest: dateTime.toISOString()
      }
    }
  } catch (err) {
    return null
  }
}
