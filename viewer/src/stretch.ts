// The stretch of days on screen, as its first and last day: how it moves, grows and shrinks inside a well's record.
import { clamp } from "./model";

export type Days = [from: number, to: number];

/** How long the charts take from one stretch to another, and how long they go on after a finger that dragged them has let go, in milliseconds. They begin three times as fast as they go on average, and slow down. */
export const GLIDE = 280;
export const COAST = 600;

/** The shortest stretch that dragging and zooming lead to, as the days from its first one to its last. */
export const LEAST = 7;
/** The same from a stretch that is on the charts. It can be shorter already, where its days were asked for by their dates. */
export const leastOf = ([from, to]: Days): number => Math.min(LEAST, to - from);

/** Whether a stretch is so close to the length of the record that all of the record is shown for it. */
export const isWhole = (length: number, days: number): boolean => length >= days * 0.9;

/** A stretch of some length around a day, kept inside the record. */
export function around(day: number, length: number, days: number): Days {
  if (isWhole(length, days)) return [0, days - 1];
  const from = clamp(Math.round(day - length / 2), 0, days - 1 - length);
  return [from, from + length];
}

/** The day that some days on the charts are about: the open one while it is among them, or else the one in their middle. All of a record is about the day that the first thing listed in it began. */
export function centre([lo, hi]: Days, days: number, open: number | null, listed?: number): number {
  if (open != null && open >= lo && open <= hi) return open;
  return listed != null && hi - lo >= days - 1 ? listed : (lo + hi) / 2;
}

/** The stretch between two days, whichever of them comes first. It is kept inside the record, and is never shorter than `least`. */
export function between(one: number, other: number, days: number, least = LEAST): Days {
  const [from, to] = [Math.min(one, other), Math.max(one, other)].map((day) => clamp(day, 0, days - 1));
  return to - from >= least ? [from, to] : around((from + to) / 2, least, days);
}

/** The same stretch some days later or earlier. It stops at the ends of the record. */
export function moved([from, to]: Days, by: number, days: number): Days {
  const step = clamp(Math.round(by), -from, days - 1 - to);
  return [from + step, to + step];
}

/** The stretch of the same length right after another one, or right before it. At an end of the record it is the last one that fits, which can have some days in common with the other. */
export const nextTo = ([from, to]: Days, side: 1 | -1, days: number): Days => moved([from, to], side * (to - from + 1), days);

/** A finger that drags the charts: where it was last, when that was, and how fast it went, in pixels for each millisecond. */
export interface Pace {
  x: number;
  at: number;
  speed: number;
}

/** The same once the finger has gone on to another place. Its steps are uneven, so its speed changes only in part with each of them. */
export const paced = ({ x, at, speed }: Pace, to: number, now: number): Pace => ({ x: to, at: now, speed: 0.4 * speed + (0.6 * (to - x)) / Math.max(1, now - at) });

/** The stretch that the charts come to rest on when a finger lets go of them: further on in its direction, by no more days than there are on them. They stay where they are if the finger had come to rest before that. `wide` is the width of a day in pixels. */
export function carried([from, to]: Days, { at, speed }: Pace, now: number, wide: number, days: number): Days {
  const length = to - from + 1;
  const by = now - at < 60 ? (speed * COAST) / 3 / wide : 0;
  return moved([from, to], clamp(-by, -length, length), days);
}

/** The stretch with one end pulled to another day. */
export function pulled([from, to]: Days, end: "from" | "to", day: number, days: number): Days {
  const least = leastOf([from, to]);
  return end === "from" ? [clamp(day, 0, to - least), to] : [from, clamp(day, from + least, days - 1)];
}

/** A period that a visitor is choosing, as its first and its last day. The last one is missing until it is chosen. */
export type Period = [from: number, to: number | null];

/** The period after a press on a day. As its first day it starts a new one, and so does a day that isn't after the first one. */
export const marked = ([from]: Period, end: "from" | "to", day: number): Period => (end === "to" && day > from ? [from, day] : [day, null]);

/** The period with a day typed as one of its ends. A last day that isn't after a new first one is left out. */
export const typed = ([from, to]: Period, end: "from" | "to", day: number): Period => (end === "to" ? [from, day] : [day, to != null && to > day ? to : null]);

/** The stretch that puts two of its days under two fingers again, where they have moved to: `at` holds their places as shares of the chart's width. It is never shorter than `least`. */
export function pinched([one, other]: Days, at: [number, number], days: number, least = LEAST): Days {
  const [near, far] = one <= other ? [0, 1] : [1, 0];
  const between = Math.max(1e-3, at[far] - at[near]);
  const length = clamp(Math.round(Math.abs(other - one) / between), least, days - 1);
  const from = clamp(Math.round(Math.min(one, other) - at[near] * length), 0, days - 1 - length);
  return [from, from + length];
}

/** The stretch made longer or shorter by a factor, with one of its days staying where it is on screen. */
export function zoomed([from, to]: Days, day: number, by: number, days: number): Days {
  const length = clamp(Math.round((to - from) * by), leastOf([from, to]), days - 1);
  const share = to > from ? (day - from) / (to - from) : 0.5;
  const first = clamp(Math.round(day - share * length), 0, days - 1 - length);
  return [first, first + length];
}
