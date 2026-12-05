/**
 * How `Date` values are read when they become cells: `"utc"` (default) writes their UTC date and
 * time, `"local"` the runtime's local time, and an IANA name such as `"Europe/Paris"` the wall clock
 * in that zone.
 */
export type TimeZone = "utc" | "local" | (string & {});

/** Returns a Date whose UTC parts are the wall clock of the given Date in a zone. */
export type WallClock = (date: Date) => Date;

const DAY_MS = 86_400_000;

const wallClocks = new Map<string, WallClock>();

/**
 * The wall-clock shift for a zone, or `undefined` for UTC. Throws a clear error for a name the
 * runtime does not know.
 */
export function createWallClock(zone: TimeZone | undefined): WallClock | undefined {
  if (zone === undefined || zone === "utc") return undefined;
  let wallClock = wallClocks.get(zone);
  if (!wallClock) {
    wallClock = zone === "local" ? localWallClock : ianaWallClock(zone);
    wallClocks.set(zone, wallClock);
  }
  return wallClock;
}

function localWallClock(date: Date) {
  const time = date.getTime();
  if (Number.isNaN(time)) return date;
  return new Date(time - date.getTimezoneOffset() * 60_000);
}

function ianaWallClock(zone: string): WallClock {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch (cause) {
    throw new Error(
      `Unknown time zone "${zone}". Use "utc", "local", or an IANA name such as "Europe/Paris".`,
      { cause },
    );
  }

  // Offset in ms at an instant, from the zone's wall clock read to the second.
  const offsetAt = (time: number) => {
    let year = 0;
    let month = 0;
    let day = 0;
    let hour = 0;
    let minute = 0;
    let second = 0;
    for (const part of format.formatToParts(time)) {
      if (part.type === "year") year = Number(part.value);
      else if (part.type === "month") month = Number(part.value);
      else if (part.type === "day") day = Number(part.value);
      else if (part.type === "hour") hour = Number(part.value);
      else if (part.type === "minute") minute = Number(part.value);
      else if (part.type === "second") second = Number(part.value);
    }
    const wall = Date.UTC(year, month - 1, day, hour, minute, second);
    // Date.UTC maps years 0-99 to 1900-1999.
    const wallTime = year < 100 ? new Date(wall).setUTCFullYear(year) : wall;
    return wallTime - Math.floor(time / 1000) * 1000;
  };

  // One offset per UTC day, or NaN on a day the offset changes (a DST switch): computed per call.
  const offsetByDay = new Map<number, number>();
  return (date) => {
    const time = date.getTime();
    if (Number.isNaN(time)) return date;
    const dayIndex = Math.floor(time / DAY_MS);
    let offset = offsetByDay.get(dayIndex);
    if (offset === undefined) {
      const start = offsetAt(dayIndex * DAY_MS);
      const end = offsetAt(dayIndex * DAY_MS + DAY_MS - 1000);
      offset = start === end ? start : Number.NaN;
      offsetByDay.set(dayIndex, offset);
    }
    return new Date(time + (Number.isNaN(offset) ? offsetAt(time) : offset));
  };
}

/** Shifts a cell value that is a Date; other values pass through. */
export function toWallClockValue<TValue>(value: TValue, wallClock: WallClock | undefined): TValue {
  return wallClock && value instanceof Date ? (wallClock(value) as TValue) : value;
}

/**
 * Gives each resolved column the wall clock of its own `timeZone`, or the workbook's. Columns are
 * fresh objects per table, so they are updated in place.
 */
export function applyColumnTimeZones<
  TColumn extends { timeZone?: TimeZone; wallClock?: WallClock },
>(columns: TColumn[], workbookTimeZone: TimeZone | undefined): TColumn[] {
  for (const column of columns) {
    const wallClock = createWallClock(column.timeZone ?? workbookTimeZone);
    if (wallClock) column.wallClock = wallClock;
  }
  return columns;
}
