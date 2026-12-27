// The shape of the data files that `python -m surveillance.viewer` writes.
export type Trust = "valid" | "allocated" | "suspect" | "from_failed_input" | "failed" | "missing" | "not_fitted";

/** One channel of one well: a value, a trust index and a reason-set index for each day. */
export interface ChannelData {
  v: (number | null)[];
  t: string;
  r: number[];
}

export interface ChannelMeta {
  key: string;
  label: string;
  unit: string;
  kind: string;
  decimals: number;
}

export interface Reason {
  rule: string;
  trust: Trust;
  text: string;
}

/** A run of days from `start`, with some channels. */
export interface Series {
  start: string;
  days: number;
  channels: Record<string, ChannelData>;
  /** Readings the events layer changes: channel, day, trust index, reason-set index. */
  events_diff: [string, number, number, number][];
}

/** Some days of a well, with what the well was doing on each. */
export interface Stretch extends Series {
  name: string;
  context: number[];
}

/** The two checks for a change in how a well behaves: a sudden one, and water that builds up slowly. */
export type Check = "sudden" | "water";

/** What points to a change besides the readings: the crew's work, a mark by both AI agents, or nothing. */
export type Behind = "job" | "marked" | "nothing";

/** One alarm of a check, with what is known behind it. Its days are days of the well's record. */
export interface Alarm {
  check: Check;
  raised: number;
  last: number;
  /** When the change behind it began. */
  begins: number;
  /** The first and last day of the two stretches that were compared when it was raised, the median of the later one, and the range it had to leave. */
  compared: [[number, number], [number, number]];
  level: number;
  low: number;
  high: number;
  /** How far the index moved, in percent, or how far the water rose, in points. */
  change: number;
  /** Whether the days that followed showed the same. */
  confirmed: boolean;
  behind: Behind;
  /** What else was going on: the well was just back from a shut-in, or its choke was moved. */
  beside: "restart" | "choke_move" | "";
  /** The name of the crew's job, where one is behind it. */
  job: string;
  /** The first and last day of the two sides of the change, where it was largest, and the medians on them. */
  measured: [[number, number], [number, number]];
  before: Record<string, number | null>;
  after: Record<string, number | null>;
  /** How much heavier the fluid in the well had become, in bar, at a rise in water. Nothing where no working gauge could tell. */
  heavier: number | null;
}

/** A piece of the crew's work on a well, in their own words. */
export interface JobWork {
  date: string;
  time: string;
  work: string;
  report: string;
  excerpt: string;
}

export interface Job {
  name: string;
  first: number;
  last: number;
  /** Whether it opened or closed part of the reservoir. The other jobs only logged the well. */
  opened: boolean;
  work: JobWork[];
}

/** A stretch of a well's record with the alarms raised in it, and the crew's work on the well. */
export interface Watched extends Stretch {
  alarms: Alarm[];
  jobs: Job[];
}

export interface Well extends Watched {
  role: string;
  /** The first and last day of each spell the well was shut in. */
  closed: [number, number][];
  order: string[];
  /** The days on which each check could tell whether the well had changed. */
  judged: Record<Check, [number, number][]>;
  /** Where the reservoir pressure behind the productivity comes from: the first and last day that rest on one reading, the pressure, and the day it was read. */
  reservoir: [from: number, to: number, bar: number, read: number][];
}

/** An alarm as the field file lists it. */
export type ListedAlarm = Pick<Alarm, "check" | "change" | "behind"> & { well: string; date: string };

/** A run of days with the same number of a well's readings flagged: its first and last day, how many readings are failed,
 *  suspect and present, and the first of the flagged ones. */
export type FlaggedDays = [from: number, to: number, failed: number, suspect: number, held: number, channel: string | null];

/** A well as the field file lists it, which is enough to draw its line on the health map. */
export interface WellListing {
  name: string;
  role: string;
  start: string;
  days: number;
  closed: [number, number][];
  flagged: FlaggedDays[];
  file: string;
}

export interface CrewEvent {
  id: string;
  well: string;
  name: string;
  reason: string;
  date: string;
  time: string;
  report: string;
  excerpt: string;
}

export interface CrewRecord {
  id: string;
  well: string;
  date: string;
  channel: string;
  finding: string;
  report: string;
  time: string;
  excerpt: string;
  note: string;
}

export interface Field {
  trust: Trust[];
  contexts: string[];
  channels: Record<string, ChannelMeta>;
  rules: Record<string, string>;
  reasons: Record<string, Reason>;
  reason_sets: string[];
  events: CrewEvent[];
  records: CrewRecord[];
  wells: WellListing[];
  /** The two drops on the first page, and the two changes, each with its alarm. */
  drops: Stretch[];
  changes: Watched[];
  /** Every alarm on every well. */
  alarms: ListedAlarm[];
  /** For each rule, the readings it gives a reason for, counted by what the reason says. */
  rule_counts: Record<string, Partial<Record<Trust, number>>>;
}
