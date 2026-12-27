// What each well, reading and finding is, in words for someone new to oil wells.

/** What each well did, and the one thing to know about its readings. */
export const SAID: Record<string, string> = {
  "F-12": "Produced oil from 2008 to 2016. Its downhole gauge, the sensor at the bottom, failed in October 2010.",
  "F-14": "Produced oil from 2008 to 2016. Its downhole gauge, the sensor at the bottom, often gave no reading until 2015.",
  "F-11": "Produced oil from 2013 to 2016. It had only a few short faults once it had started.",
  "F-15 D": "Produced oil from 2014 to 2016. In July 2016 the crew pumped in seawater and closed it for good.",
  "F-1 C": "Produced oil from 2014 to 2016. It had few faults, and none lasted more than a few days.",
  "F-5": "Pumped water into the reservoir from 2008. It was turned into a well that produces oil in April 2016.",
  "F-4": "Pumped water into the reservoir from 2008 to 2016. It had the fewest faults of the seven wells.",
};

/** What each reading is, for the explanation that opens on its name. */
export const WHAT: Record<string, string> = {
  dhp: "Pressure at the bottom of the well, beside the reservoir, which is the rock that holds the oil. It falls when the well flows and rises when the well is closed.",
  dht: "Temperature at the bottom of the well. It hardly changes from one day to the next while the well flows.",
  whp: "Pressure at the top of the well, where the oil comes out.",
  wht: "Temperature at the top of the well. The flow from the reservoir keeps it warm, so it drops when the well is closed.",
  annulus: "Pressure in the space between the well's inner and outer pipes.",
  choke: "How far the choke is open. The choke is the valve at the top of the well that controls the flow.",
  dp_choke: "How much pressure is lost as the flow passes through the choke, the valve that controls it.",
  hours: "How many hours the well ran that day.",
  oil: "Oil produced that day, as the well's share of the field's total. The shares are worked out by calculation.",
  gas: "Gas produced that day. For most of the record it was shared out between the wells in proportion to their oil, so it is an estimate.",
  water: "Water produced with the oil that day, as the well's share of the field's total. The shares are worked out by calculation.",
  wi: "Water pumped into the reservoir that day, to keep up its pressure.",
  dp_tubing: "Pressure at the bottom of the well minus the pressure at the top. Most of it is the weight of the fluid between them, so it rises when water comes in.",
  oil_rate: "The day's oil, scaled up to 24 hours. It compares days on which the well ran for different times.",
  water_cut: "Water as a share of all the liquid that the well gives.",
  gor: "Gas produced for each cubic metre of oil.",
  index: "How easily the well flows: its oil and water a day for each bar of driving pressure, which is how far the pressure in the reservoir is above the pressure at the bottom of the well. The reservoir's pressure can be read only while the well is closed, so each value rests on the highest such reading of the past year.",
};

/** The readings that each calculated one is worked out from. */
export const INPUTS: Record<string, string[]> = {
  dp_tubing: ["dhp", "whp"],
  oil_rate: ["oil", "hours"],
  water_cut: ["oil", "water"],
  gor: ["oil", "gas"],
  index: ["dhp", "oil", "water"],
};

/** The unit of every volume, for someone who hasn't met it. */
export const SM3 = "Sm³ stands for standard cubic metre, which is a cubic metre at 15 °C and normal air pressure.";
/** What a reading is, with its unit explained where that isn't an everyday one. */
export const meaning = (channel: string, unit: string): string => WHAT[channel] + (unit.includes("Sm³") ? " " + SM3 : "");

/** What each kind of mark on a chart stands for, beside a reading that passed. */
export const MARKS = {
  suspect: "Probably wrong. A rule found a fault.",
  failed: "Not a real reading. The gauge gave none, and the file still holds a number here, usually a zero.",
  change: "A real change in the well: it was closed for six hours or more that day, or seawater was pumped into it.",
};

/** Why a reading has its label, by the finding on it. What a zero means depends on the gauge, so `ZERO` has those. */
export const WHY: Record<string, string> = {
  failed_gauge: "The downhole gauge reads zero from this day to the end of the record.",
  isolated_burst: "This is one of a few days of readings with a month or more of nothing on either side. A working gauge reports every day, so it is more likely a test or a stray signal.",
  held_value: "The value is within 0.001 of the day before it. A working gauge nearly always moves by more than that.",
  flat_value: "The pressure stays within 0.05 bar for two weeks or more. A working gauge moves more than that, so this one was stuck or disconnected.",
  part_day_outage: "Pressure and temperature both fell by about the same percentage for this day. The gauge had worked for only part of it, and the missing hours were averaged in as zero.",
  first_day_back: "The gauge had just come back after reading zero, and pressure and temperature are both well below the next day's. It worked for only part of the day.",
  commissioning: "This was measured before the well first produced, so it is right for a well that hadn't started.",
  cold_reading: "The gauge reads more than 5 °C colder than usual for this well in the same state.",
  pumped_in: "The bottom of the well cooled as the pressures at the top and bottom rose. Fluid was being pumped in, so the reading is right and the well changed.",
  pressure_order: "Downhole pressure is below wellhead pressure. The column of fluid between them makes that impossible.",
  temperature_order: "Downhole temperature is below wellhead temperature. Fluid cools on its way up, so two working gauges can't read this.",
  choke_range: "A choke can't be less than 0% or more than 100% open.",
  hours_range: "The well was on stream for more hours than the day had.",
  from_failed_input: "This is calculated from a reading on the same day that failed or is suspect.",
  volume_without_hours: "A volume is recorded on a day with no hours on stream.",
  hours_without_volume: "The well was on stream and its wellhead was warm, but no volume is recorded.",
  negative_volume: "A volume can't be negative.",
  volume_against_instruments: "The volume is more than five times the usual, or under a fifth of it, while the choke and the wellhead pressure and temperature stayed where they were.",
  field_hold: "Three or more wells repeated every pressure and temperature from the day before. The recording system for the gauges had stopped, so this is the last value that it took.",
  allocated_gas: "The gas was shared out between the wells in proportion to their oil. The total is right, but this well's share is only an estimate.",
  level_shift: "After an outage the gauge came back more than 5 bar off, while the choke and the oil rate held steady.",
  no_tree: "The drilling reports show the wellhead equipment was off the well that day, so there was no instrument to read.",
  no_gauge: "The drilling reports show the downhole gauge wasn't connected that day.",
  annulus_opened: "The drilling reports show that the tubing, the well's inner pipe, had been pulled. There was no closed space left around it to measure.",
  flow_not_booked: "The drilling reports describe the well flowing that day, but the file has no hours on stream.",
  low_drawdown: "The pressure at the bottom of the well was less than 10 bar below the pressure in the reservoir. With so little between the two, a small error in either one changes this value a lot, and the check for sudden changes can't judge the well.",
};

/** What gives away a gauge that stopped during the day, where the rule for cold readings found it. */
export const STOPPED_EARLY =
  "Pressure and temperature at the bottom both fell a long way on this day. The gauge had probably worked for only part of it, and the missing hours were averaged in as zero.";

/** How the split between oil and water went wrong on a day that two wells ran for little more than half an hour. */
const split = (oil: string, water: string): string =>
  `The file has ${oil} Sm³ of oil and −${water} Sm³ of water for the half hour or so that the well ran. Water can't be below zero, so the split between the two went wrong that day, and the oil is probably far too high. The rules flag only the water.`;

/** Readings that no rule flags and that are probably wrong all the same: the wells, readings and days, and what gives each of them away. */
export const MISSED: { well: string; channels: string[]; days: [from: string, to: string][]; says: string }[] = [
  ...[
    { well: "F-14", days: ["2013-01-07"] },
    { well: "F-15 D", days: ["2014-08-28", "2015-08-29"] },
    { well: "F-1 C", days: ["2015-03-04"] },
  ].map(({ well, days }) => ({
    well,
    channels: ["dhp", "dht"],
    days: days.map((day): [string, string] => [day, day]),
    says: "Pressure and temperature both dipped for this one day, by about the same percentage when set against the days on either side. The gauge had probably missed part of the day. The rule for part-day outages didn't catch this one.",
  })),
  ...[
    { well: "F-12", days: ["2008-06-04"] },
    { well: "F-14", days: ["2009-09-04", "2009-09-06"] },
  ].map(({ well, days }) => ({
    well,
    channels: ["whp"],
    days: days.map((day): [string, string] => [day, day]),
    says: "The well was producing, so there was pressure at the top of it. The gauge read zero on the day next to this one, and had probably dropped out on this day too. The rule for dropouts looks for an exact zero, so it didn't catch this one.",
  })),
  {
    well: "F-12",
    channels: ["whp"],
    days: [["2008-06-05", "2008-06-05"]],
    says: "The gauge had dropped out on the two days before, and this value is well below the next day's 80 bar. It had probably worked for only part of the day.",
  },
  { well: "F-12", channels: ["oil"], days: [["2012-08-13", "2012-08-13"]], says: split("633", "458") },
  { well: "F-14", channels: ["oil"], days: [["2012-08-13", "2012-08-13"]], says: split("203", "59") },
  {
    well: "F-12",
    channels: ["water"],
    days: [["2008-11-21", "2008-11-21"]],
    says: "Water jumped from 13 to 734 Sm³ in a day. The next day's 683 Sm³ is flagged as a probable recording error, so this is probably one too. The rule leaves this day out, because the choke and the temperature at the top of the well had moved too.",
  },
  {
    well: "F-14",
    channels: ["annulus"],
    days: [["2008-07-10", "2012-07-21"]],
    says: "This gauge reads exactly zero on every recorded day from 10 July 2008 to 21 July 2012, so it was probably not working. No rule covers this.",
  },
];

/** Why a zero can't be a reading, by the gauge that wrote it. */
export const ZERO: Record<string, string> = {
  dhp: "There is always pressure at the bottom of a well, so the gauge gave no reading that day.",
  dht: "It is always warm at the bottom of a well, so the gauge gave no reading that day.",
  whp: "There is always pressure at the top of a well that flows, so the gauge gave no reading that day.",
  wht: "The temperature at the top of a well is never exactly zero, so the gauge gave no reading that day.",
};
/** The same for the pressure at the top of a well that is closed, which can be zero. */
export const BOTH_ZERO = "The pressure at the top of a closed well can fall to zero. Here the temperature is zero or missing as well, so neither gauge gave a reading that day.";

/** Days on which gauges that work stood still, and what that comes down to. */
export const STILL: { wells: string[]; from: string; to: string; is: string; says: string }[] = [
  {
    wells: ["F-12", "F-14"],
    from: "2011-04-18",
    to: "2011-04-26",
    is: "Probably written down by hand",
    says: "From 18 to 25 April 2011 every value on F-12 and F-14 has only one decimal place, so they were probably taken down by hand. A rounded value can stay the same for days in a working gauge.",
  },
  {
    wells: ["F-12", "F-14"],
    from: "2011-10-28",
    to: "2011-10-29",
    is: "Probably a fault in the recording system",
    says: "Every gauge on F-12 and F-14 repeated its value on these two days, so the recording system had probably stopped.",
  },
];

/** The readings to set beside each one: the ones that move with it when the well changes. */
export const BESIDE: Record<string, string[]> = {
  dhp: ["whp", "oil", "wi"],
  dht: ["dhp", "whp", "oil"],
  whp: ["wht", "dhp", "oil", "wi"],
  wht: ["whp", "oil"],
  annulus: ["whp", "wht"],
  choke: ["whp", "oil", "wi"],
  dp_choke: ["choke", "whp"],
  hours: ["oil", "wi", "whp"],
  oil: ["hours", "whp"],
  gas: ["oil", "hours"],
  water: ["oil", "hours"],
  wi: ["hours", "whp"],
  dp_tubing: ["dhp", "whp"],
  oil_rate: ["oil", "hours"],
  water_cut: ["water", "oil"],
  gor: ["gas", "oil"],
  index: ["dhp", "oil"],
};

/** The readings that a finding rests on. They stand beside the reading ahead of the usual ones. */
export const PROOF: Record<string, string[]> = {
  part_day_outage: ["dhp", "dht"],
  first_day_back: ["dhp", "dht"],
  temperature_order: ["dht", "wht"],
  volume_against_instruments: ["choke", "whp"],
};

/** What the well was doing. */
export const DOING: Record<string, string> = {
  flowing: "Flowing all day",
  flowing_part: "Flowing for part of the day",
  injecting: "Injecting all day",
  injecting_part: "Injecting for part of the day",
  shut_in: "Closed, with nothing flowing",
  before_start: "Not yet producing",
  empty_row: "Nothing recorded",
  no_row: "No entry in the file",
};

/** What a report says of the well's equipment, in words for someone who doesn't know the parts of a well. */
export const DID: Record<string, string> = {
  "Tree installed": "Valves fitted on top of the well",
  "Tree lifted": "Valves taken off the top of the well",
  "Gauge connected": "Downhole gauge connected",
  "Gauge cable cut": "Cable to the downhole gauge cut",
  "Tubing hanger pulled": "Inner pipe pulled out of its seat",
  "Flow with no hours booked": "Well flowed, but no hours were recorded",
};

/** The crew's short names and trade words, as they write them in the daily reports. */
const CREW: [RegExp, string][] = [
  [/\bDHPG\b/, "DHPG is the downhole pressure gauge"],
  [/\bDHTG\b/, "DHTG is the downhole temperature gauge"],
  [/\bDHSV\b/, "DHSV is the safety valve down in the well"],
  [/\bXM?T\b/, "XT or XMT is the set of valves on top of the well"],
  [/\bTH\b/, "TH is the tubing hanger, which holds up the inner pipe"],
  [/\btubing hanger\b/, "The tubing hanger holds up the inner pipe"],
  [/\bcontrol lines\b/, "The control lines run down the well to its gauge and its safety valve"],
  [/\bmultibowl\b/, "The multibowl is the part of the wellhead that the pipes hang from"],
  [/\b[Mm]oon ?pool\b/, "The moonpool is the opening in the floor of the rig, above the wells"],
  [/\bbullheaded\b/, "Bullheaded means pumped down the well under pressure"],
  [/\bWHP\b/, "WHP is the wellhead pressure"],
  [/\bBHA\b/, "BHA is the set of tools lowered into the well"],
  [/\bRIH\b/, "RIH means lowered into the well"],
  [/\bSW\b/, "SW is seawater"],
  [/\bPLT\b/, "PLT is a tool that measures the flow along the well"],
  [/\bMD\b|\bmMD\b/, "MD is the depth measured along the well"],
  [/\b[Pp]erforat(?:ed|ion)\b/, "To perforate a well is to shoot holes through its wall into the reservoir"],
  [/\bplug\b/, "A plug closes off the well below it"],
  [/\bstraddle\b/, "A straddle is a length of pipe that covers old holes and closes them off"],
];

/** What the short names and trade words in a piece of a report mean. */
export const inFull = (text: string): string =>
  CREW.filter(([name]) => name.test(text))
    .map(([, means]) => means + ".")
    .join(" ");
