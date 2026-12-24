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

export interface Well extends Stretch {
  role: string;
  /** The first and last day of each spell the well was shut in. */
  closed: [number, number][];
  order: string[];
}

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
  /** The two drops on the first page. */
  drops: Stretch[];
  /** For each rule, the readings it gives a reason for, counted by what the reason says. */
  rule_counts: Record<string, Partial<Record<Trust, number>>>;
}
