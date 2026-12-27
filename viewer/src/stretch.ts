// The stretch of days on screen, as its first and last day: how it moves, grows and shrinks inside a well's record.
import { clamp } from "./model";

export type Days = [from: number, to: number];

/** The shortest stretch that can be shown. */
export const LEAST = 7;

/** Whether a stretch is so close to the length of the record that all of the record is shown for it. */
export const isWhole = (length: number, days: number): boolean => length >= days * 0.9;

/** A stretch of some length around a day, kept inside the record. */
export function around(day: number, length: number, days: number): Days {
  if (isWhole(length, days)) return [0, days - 1];
  const from = clamp(Math.round(day - length / 2), 0, days - 1 - length);
  return [from, from + length];
}

/** The stretch between two days, whichever of them comes first. It is kept inside the record, and is never shorter than the shortest one. */
export function between(one: number, other: number, days: number): Days {
  const [from, to] = [Math.min(one, other), Math.max(one, other)].map((day) => clamp(day, 0, days - 1));
  return to - from >= LEAST ? [from, to] : around((from + to) / 2, LEAST, days);
}

/** The same stretch some days later or earlier. It stops at the ends of the record. */
export function moved([from, to]: Days, by: number, days: number): Days {
  const step = clamp(Math.round(by), -from, days - 1 - to);
  return [from + step, to + step];
}

/** The stretch with one end pulled to another day. */
export function pulled([from, to]: Days, end: "from" | "to", day: number, days: number): Days {
  return end === "from" ? [clamp(day, 0, to - LEAST), to] : [from, clamp(day, from + LEAST, days - 1)];
}

/** The stretch with one end set to a day that a visitor names. Where that day lies beyond the other end, all of the stretch goes along, as long as it was. */
export function withEnd([from, to]: Days, end: "from" | "to", day: number, days: number): Days {
  const [at, length] = [clamp(day, 0, days - 1), to - from];
  if (end === "from") return at + LEAST <= to ? [at, to] : [Math.min(at, days - 1 - LEAST), Math.min(at + length, days - 1)];
  return at - LEAST >= from ? [from, at] : [Math.max(at - length, 0), Math.max(at, LEAST)];
}

/** The stretch that puts two of its days under two fingers again, where they have moved to: `at` holds their places as shares of the chart's width. */
export function pinched([one, other]: Days, at: [number, number], days: number): Days {
  const [near, far] = one <= other ? [0, 1] : [1, 0];
  const between = Math.max(1e-3, at[far] - at[near]);
  const length = clamp(Math.round(Math.abs(other - one) / between), LEAST, days - 1);
  const from = clamp(Math.round(Math.min(one, other) - at[near] * length), 0, days - 1 - length);
  return [from, from + length];
}

/** The stretch made longer or shorter by a factor, with one of its days staying where it is on screen. */
export function zoomed([from, to]: Days, day: number, by: number, days: number): Days {
  const length = clamp(Math.round((to - from) * by), LEAST, days - 1);
  const share = to > from ? (day - from) / (to - from) : 0.5;
  const first = clamp(Math.round(day - share * length), 0, days - 1 - length);
  return [first, first + length];
}
