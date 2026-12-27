// A date that a visitor types or pastes, in any of the ways that people and databases write one. Where the day and the month
// are both numbers the day comes first, unless only the other order gives a date.
import { isDate } from "./model";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The month that a number or a word stands for, counted from 1. A word needs its first three letters. */
function monthIn(text: string): number {
  if (/^\d/.test(text)) return +text;
  return text.length >= 3 ? MONTHS.findIndex((name) => name.startsWith(text)) + 1 : 0;
}

const iso = (year: number, month: number, day: number): string => [year, month, day].map((n) => String(n).padStart(2, "0")).join("-");
const lastOf = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The time of day behind a date that was copied from a table. */
const TIME = /[t ]\d{1,2}:\d\d(:\d\d(\.\d+)?)?( ?(z|[+-]\d\d:?\d\d))?$/;

/** The first and the last date that a text stands for, such as 2010-10-05: the same one twice for a day, and the two ends of a month or of a year. A date without a year is one of the year given. Nothing where the text is no date. */
export function datesIn(text: string, inYear?: number): [first: string, last: string] | null {
  const plain = text.toLowerCase().trim().replace(TIME, "").replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3").replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/\b(of|(mon|tue|wed|thu|fri|sat|sun)[a-z]*)\b/g, "");
  const parts: string[] = plain.match(/\d+|[a-z]+/g) ?? [];
  const full = /^\d{4}$/;
  // From here on the year comes first, and the day last.
  if (!full.test(parts[0] ?? "")) {
    parts.reverse();
    if (+parts[1] > 12 && +parts[2] <= 12) parts.push(...parts.splice(1, 1));
  }
  if (/^[a-z]/.test(parts[2] ?? "")) parts.push(...parts.splice(1, 1));
  const [year = "", month, day, ...more] = parts;
  // Only a whole date can have its year in two figures. In "10/10" it could be a day.
  if (more.length || !(full.test(year) || (day && /^\d{2}$/.test(year)))) return inYear && !parts.some((part) => full.test(part)) && /[^\d ]/.test(plain) ? datesIn(`${plain} ${inYear}`) : null;
  const of = +year < 100 ? 2000 + +year : +year;
  const [from, to] = month ? [monthIn(month), monthIn(month)] : [1, 12];
  const [first, last] = [iso(of, from, day ? +day : 1), iso(of, to, day ? +day : lastOf(of, to))];
  return isDate(first) && isDate(last) ? [first, last] : null;
}
