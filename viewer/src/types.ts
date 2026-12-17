export type Trust = "valid" | "allocated" | "suspect" | "from_failed_input" | "failed" | "missing" | "not_fitted";

export type Summary = Partial<Record<Trust, number>>;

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

/** A run of days from `start`, with some channels: a whole well, or a stretch of one. */
export interface Series {
  start: string;
  days: number;
  channels: Record<string, ChannelData>;
  /** Readings the events layer changes: channel, day, trust index, reason-set index. */
  events_diff: [string, number, number, number][];
}

export interface WellListing {
  name: string;
  role: string;
  start: string;
  days: number;
  summary: Summary;
  file: string;
}

export interface Well extends Series {
  name: string;
  role: string;
  summary: Summary;
  context: number[];
  order: string[];
}

export interface Snippet {
  key: string;
  well: string;
  channel: string;
  start: string;
  end: string;
  v: (number | null)[];
  t: string;
  r: number[];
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

export interface Example {
  title: string;
  well: string;
  channel: string;
  date: string;
  start: string;
  end: string;
}

export interface Field {
  trust: Trust[];
  contexts: string[];
  channels: Record<string, ChannelMeta>;
  rules: Record<string, string>;
  reasons: Record<string, Reason>;
  reason_sets: string[];
  summary: Summary;
  readings: number;
  events: CrewEvent[];
  records: CrewRecord[];
  examples: Example[];
  wells: WellListing[];
  snippets: Snippet[];
  rule_counts: Record<string, Summary>;
  rule_examples: Record<string, { well: string; channel: string; date: string }>;
}
