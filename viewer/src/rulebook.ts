// What each rule and each check for changes looks for, in words, with a stretch of the record that shows it. The Rules page
// lists them, and the name of a rule elsewhere explains itself with them.
import type { Check, Field, Trust } from "./types";

/** A stretch of the record that shows a fault or a change, and the day to open. */
export interface Shape {
  well: string;
  channel: string;
  from: string;
  to: string;
  open: string;
  /** The reading that tells what happened, drawn under the first. */
  beside?: string;
  /** The bottom and top of one axis for both readings, where one is measured against the other. */
  axis?: [number, number];
}

export interface RuleText {
  code: string;
  /** A name for something the rules let through that is no rule of its own, and its address on the page. */
  name?: string;
  id?: string;
  says: string;
  /** What it checks to the number, for a reader who wants to hold it against a reading. */
  exact: string;
  /** Which of the readings with this rule on them to count. All of them, unless it is named. */
  counts?: Trust;
  /** The check for changes that this is. It has alarms to count in place of readings. */
  check?: Check;
  shape?: Shape;
}

export interface Group {
  name: string;
  /** The drawing beside its name. */
  icon: string;
  about: string;
  rules: RuleText[];
  /** Whether the shapes pick out the days the well changed. */
  blue?: boolean;
  /** Where to read more: the words of a link, and its place in the repository. */
  more?: [string, string];
}

export const GROUPS: Group[] = [
  {
    name: "Faulty gauges",
    icon: "dead",
    about: "A gauge, the sensor that takes a reading, can fail, stick on one value or work for only part of the day. These rules don't look for slow drift, where a gauge moves away from the true value over months.",
    rules: [
      {
        code: "R1",
        says: "The gauge reads zero from one day to the end of the record. The rule also catches a few days of readings with nothing for a month before and after, since a working gauge reports every day.",
        exact: "At zero for 30 days or more, from the day after the last positive pressure to the end of the record. A burst is 7 days or fewer of readings, with 30 days or more without one on each side.",
        shape: { well: "F-12", channel: "dhp", from: "2010-07-15", to: "2011-01-10", open: "2010-10-12" },
      },
      {
        code: "R2",
        says: "A zero that can't be true, such as no pressure at the bottom of a flowing well, or a gauge that stays at zero through a month of flow.",
        exact: "A downhole pressure or temperature at zero, or a wellhead temperature within 0.01 °C of zero. A zero wellhead pressure counts while the well is on stream, or when the wellhead temperature is zero or blank. A zero annulus pressure counts in a run of zeros that covers 30 days or more on stream.",
        shape: { well: "F-14", channel: "dhp", from: "2009-03-20", to: "2009-04-24", open: "2009-04-05" },
      },
      {
        code: "R3",
        says: "The gauge is stuck on one value: the same reading for days, or a pressure that stays flat for two weeks. A working gauge nearly always moves a little.",
        exact: "The same to 0.001 on two or more days after the first, or a pressure that stays within 0.05 bar for 14 days or more. The choke is left out, since it is a setting, and so are readings within 0.01 of zero.",
        shape: { well: "F-12", channel: "dhp", beside: "whp", from: "2008-04-28", to: "2008-05-19", open: "2008-05-15" },
      },
      {
        code: "R4",
        says: "Pressure and temperature fall by the same percentage on the same day. The gauge worked for only part of the day, and the missing hours were averaged in as zero.",
        exact: "Both readings at one fraction of the day before or the day after, or of the level midway between the two. Also a gauge's first days back after zero, while both readings sit below 90% of the next day's.",
        shape: { well: "F-12", channel: "dhp", beside: "dht", from: "2009-08-18", to: "2009-09-16", open: "2009-09-02" },
      },
      {
        code: "R6",
        says: "The bottom of the well reads much colder than usual, and nothing else explains it.",
        exact: "More than 5 °C colder than usual for the well in the same state: its median when closed, its last 30 full days when flowing, and the colder of the two on a day of both.",
        counts: "suspect",
        shape: { well: "F-12", channel: "dht", from: "2008-06-14", to: "2008-07-16", open: "2008-06-30" },
      },
      {
        code: "R7",
        says: "The bottom of the well reads colder than the top, or has less pressure than the top. Or a flowing well has less pressure at the top than it loses in the choke. Working gauges can't show that.",
        exact: "Downhole below wellhead in pressure or temperature, a wellhead pressure below the choke pressure drop while the well flows, a choke outside 0 to 100%, or more than 24 hours on stream (25 when the clocks go back).",
        shape: { well: "F-14", channel: "dht", beside: "wht", axis: [30, 108], from: "2013-05-01", to: "2013-05-30", open: "2013-05-15" },
      },
      {
        code: "R13",
        says: "After an outage, a gauge comes back several bar too high or too low. When such faults were added on purpose, the rule caught 74% of them.",
        exact: "Downhole minus wellhead pressure moves by more than 5 bar between the week before an outage and the week after, with the choke within 2 points and the oil rate within 10%.",
      },
    ],
  },
  {
    name: "Faulty records",
    icon: "hold",
    about: "Here the gauges worked, and the mistake is in how the day was recorded.",
    rules: [
      {
        code: "R11",
        says: "Three or more wells repeat every pressure and temperature from the day before. The recording system for the gauges had stopped, and carried their last values forward.",
        exact: "Three or more wells repeat every working pressure and temperature from the day before, to 0.001.",
        shape: { well: "F-15 D", channel: "wht", beside: "whp", from: "2015-01-06", to: "2015-01-31", open: "2015-01-18" },
      },
      {
        code: "R9",
        says: "The day has hours on stream but no volume, a volume but no hours, half a day of hours but a full day's volume, or a volume below zero. Hours on stream is the time a well ran that day.",
        exact: "With no hours, a volume under a tenth of the usual full day is flagged itself, and above that the hours are. With no volume, the wellhead must have warmed to half its usual flowing temperature. Hours of 16 or less are flagged beside 90% or more of the usual full day's volume, when the choke and wellhead readings are steady. Oil is flagged beside water below zero when its rate is over five times the usual.",
        shape: { well: "F-15 D", channel: "oil", beside: "hours", from: "2014-01-16", to: "2014-02-05", open: "2014-01-31" },
      },
      {
        code: "R10",
        says: "A volume jumps to five times the usual while the pressure at the top of the well holds steady.",
        exact: "More than five times the median of the 15 days around it, or under a fifth, by at least 300 Sm³ of oil or water or 45,000 Sm³ of gas. The day has 12 hours or more, and the choke and wellhead readings sit near their own medians.",
        shape: { well: "F-12", channel: "water", beside: "whp", from: "2008-05-10", to: "2008-05-30", open: "2008-05-25" },
      },
    ],
  },
  {
    name: "Values worked out from others",
    icon: "rate",
    about: "Some values in the file are calculated from other readings, so a fault in a reading carries into them.",
    rules: [
      {
        code: "R8",
        says: "A value calculated from another reading that was flagged or missing that day, such as the pressure drop in the choke on a day when the pressure at the top of the well was wrong.",
        exact: "An input on the same day failed, is suspect or is missing. This covers the tubing pressure drop, oil rate, water cut and gas-oil ratio, and the choke pressure drop, which looks calculated from the wellhead pressure.",
        shape: { well: "F-12", channel: "dp_tubing", from: "2010-07-15", to: "2011-01-10", open: "2010-10-12" },
      },
      {
        code: "R12",
        says: "The gas was shared out between the wells in proportion to their oil. The total is right, but each well's share is an estimate, so it is labelled allocated and doesn't count as a fault.",
        exact: "A gas-oil ratio equal to another well's on the same day, to within 0.01%.",
        shape: { well: "F-12", channel: "gas", from: "2009-02-20", to: "2009-04-20", open: "2009-03-16" },
      },
    ],
  },
  {
    name: "Real changes that pass",
    icon: "shut",
    about: "Each of these can look like a fault in one reading, until the well's other readings show that it is real. Blue marks the days a well was closed, or had seawater pumped into it.",
    blue: true,
    rules: [
      {
        code: "",
        name: "Well closed",
        says: "The oil stops, and the pressure at the bottom rises on the same day.",
        exact: "On a chart, blue marks the days a well was closed for six hours or more. A short day isn't marked where as much flowed as on a full one, and the choke doesn't show a stop either.",
        shape: { well: "F-14", channel: "dhp", beside: "oil", from: "2009-09-12", to: "2009-10-14", open: "2009-09-27" },
      },
      {
        code: "R6",
        name: "Seawater pumped in",
        id: "seawater",
        says: "The bottom of the well cools as the pressure at the top jumps, because cold seawater is being pumped in.",
        exact: "A cold reading within 2 days of the wellhead pressure rising by 10 bar or more, on a well that is closed, with the downhole pressure no lower than before.",
        counts: "valid",
        shape: { well: "F-15 D", channel: "dht", beside: "whp", from: "2016-06-14", to: "2016-07-12", open: "2016-07-10" },
      },
      {
        code: "R5",
        says: "Readings from before a well first produced. They are right for a well that hasn't started, so they pass with a note.",
        exact: "Every downhole reading before the day the well first produced. It stays valid unless another rule flags it.",
        shape: { well: "F-1 C", channel: "dhp", from: "2014-04-11", to: "2014-05-12", open: "2014-04-15" },
      },
    ],
  },
  {
    name: "Explained by the crew's reports",
    icon: "report",
    about: "The crew's drilling reports explain some readings that the rules can only call suspect. The reports are left out of the labels unless you switch them on, so that they can still be used to test the rules.",
    rules: [
      {
        code: "E1",
        says: "The wellhead equipment, called the Christmas tree, was off the well that day, so there was no instrument to read.",
        exact: "Wellhead pressure and temperature, before the tree was installed or after it was lifted.",
        shape: { well: "F-14", channel: "whp", from: "2016-06-20", to: "2016-09-17", open: "2016-08-20" },
      },
      {
        code: "E2",
        says: "The downhole gauge wasn't connected that day: not yet hooked up, or its cable cut.",
        exact: "Downhole pressure and temperature, before the gauge was connected or after its cable was cut.",
        shape: { well: "F-14", channel: "dhp", from: "2008-04-20", to: "2008-08-10", open: "2008-05-15" },
      },
      {
        code: "E3",
        says: "The tubing had been pulled, so there was no closed space left around it to measure.",
        exact: "Annulus pressure, after the tubing hanger was pulled.",
        shape: { well: "F-14", channel: "annulus", from: "2016-06-20", to: "2016-09-17", open: "2016-08-26" },
      },
      {
        code: "E4",
        says: "The well flowed that day, but the file has no hours on stream.",
        exact: "Hours on stream, on the day itself.",
        shape: { well: "F-1 C", channel: "hours", from: "2014-11-20", to: "2014-12-20", open: "2014-12-04" },
      },
    ],
  },
  {
    name: "Checks for changes in the wells",
    icon: "alarm",
    about: "Two checks go through the readings labelled valid, one day at a time, and compare each well with its own past. An alarm is a prompt for an engineer to look at the well.",
    more: ["How the checks work and how they were tested", "docs/how-it-works.md#10-detecting-changes-in-well-behaviour"],
    rules: [
      {
        code: "",
        name: "Sudden changes",
        id: "sudden",
        check: "sudden",
        says: "Over a week of flow, the well gives much more or much less oil and water for each bar of pressure driving it than over the two weeks of flow before. The check needs a working gauge at the bottom of the well. The flow comes from the recorded volumes, which are each well's share of the field's total, so a change in how the total is shared out can raise an alarm too.",
        exact: "The median productivity index of 7 days of flow against the 14 before. The change is more than twice the well's usual one, which is the size that 90% of its changes in the past year stayed under, and at least 3%. The reservoir's pressure is 10 bar or more above the downhole pressure. With the flow worked out from the choke in place of the recorded volumes, the index moves the same way by at least half as much, unless the choke itself was moved by more than a quarter.",
        shape: { well: "F-15 D", channel: "index", from: "2015-05-15", to: "2015-10-31", open: "2015-08-19" },
      },
      {
        code: "",
        name: "Rises in water",
        id: "water",
        check: "water",
        says: "The share of water in the liquid rises clearly above its highest level of two to six months earlier. Oil and water aren't measured well by well. The field's total is shared out between the wells by calculation, and a change in the shares can look like water arriving. The check can't reliably tell the two apart.",
        exact: "The median water cut of the last 14 days of flow against the highest such level 60 to 180 days of flow earlier. The rise is more than twice the well's usual one, which is the size that 90% of its rises in the past year stayed under, and at least 2.5 points. The downhole pressure shows a heavier fluid, by 0.4 bar or more for each point of water, unless the well has no working downhole gauge.",
        shape: { well: "F-14", channel: "water_cut", from: "2008-11-01", to: "2009-12-31", open: "2009-06-23" },
      },
    ],
  },
];

/** The address of a rule on the Rules page. Something that the rules let through has one only where it is given. */
export const idOf = ({ id, name, code }: RuleText): string => id ?? (name ? "" : code);

/** The name of a rule and what it looks for, by its address. */
export function ruleOf(field: Field, address: string): { name: string; says: string } {
  const { name, code, says } = GROUPS.flatMap((g) => g.rules).find((r) => idOf(r) === address)!;
  return { name: name ?? field.rules[code], says };
}
