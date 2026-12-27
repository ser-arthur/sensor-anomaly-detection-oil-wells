// What each well, reading and finding is, in words for someone new to oil wells.

/** What each well did, and the one thing to know about its readings. */
export const SAID: Record<string, string> = {
  "F-12": "produced oil from 2008 to 2016. Its downhole gauge, the sensor at the bottom, failed in October 2010 and read zero from then on.",
  "F-14": "produced oil from 2008 to 2016. Its downhole gauge, the sensor at the bottom, kept dropping out until 2015.",
  "F-11": "produced oil from 2013 to 2016. It had only a few short faults once it had started.",
  "F-15 D": "produced oil from 2014 to 2016. In July 2016 the crew pumped in seawater and closed it for good.",
  "F-1 C": "produced oil from 2014 to 2016. It had few faults, and none lasted more than a few days.",
  "F-5": "pumped water into the reservoir from 2008, then produced oil from April 2016. The file has no readings from the bottom of this well.",
  "F-4": "pumped water into the reservoir from 2008 to 2016. It had the fewest faults of the seven wells.",
};

/** What each reading measures. */
export const WHAT: Record<string, string> = {
  dhp: "Pressure at the bottom of the well",
  dht: "Temperature at the bottom of the well",
  whp: "Pressure at the top of the well",
  wht: "Temperature at the top of the well",
  annulus: "Pressure between the well's inner and outer pipes",
  choke: "How far the valve that controls the flow is open",
  dp_choke: "Pressure lost across the valve that controls the flow",
  hours: "How long the well ran that day",
  oil: "Oil produced that day",
  gas: "Gas produced that day",
  water: "Water that came up with the oil",
  wi: "Water pumped into the reservoir",
  dp_tubing: "Pressure at the bottom of the well minus that at the top",
  oil_rate: "The day's oil, scaled to 24 hours on stream",
  water_cut: "Water as a share of the liquid produced",
  gor: "Gas produced for each volume of oil",
  index: "Oil and water a day for each bar of driving pressure",
};

/** The name of each reading under the heading of its place on the well, which already says where it is. */
export const HERE: Record<string, string> = { whp: "Pressure", wht: "Temperature", dhp: "Pressure", dht: "Temperature" };

/** Why a reading has its label, by the finding on it. */
export const WHY: Record<string, string> = {
  failed_gauge: "The downhole gauge reads zero from this day to the end of the record.",
  isolated_burst: "This is one of a few days of readings with a month or more of nothing on either side. A working gauge reports every day, so it is more likely a test or a stray signal.",
  dropout: "A zero here can't be real, so the gauge gave no reading that day.",
  held_value: "The value is the same, to 0.001, as on the days before it. A working gauge nearly always moves a little.",
  flat_value: "The pressure stays within 0.05 bar for two weeks or more. A working gauge moves more than that, so this one was stuck or disconnected.",
  part_day_outage: "Pressure and temperature both fall by the same percentage. The gauge worked for only part of the day, and the missing hours were averaged in as zero.",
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
  field_hold: "Three or more wells repeated every working reading from the day before. The recording system had stopped, so this day was never recorded.",
  allocated_gas: "The gas was shared out between the wells in proportion to their oil. The total is right, but this well's share is only an estimate.",
  level_shift: "After an outage the gauge came back more than 5 bar off, while the choke and the oil rate held steady.",
  no_tree: "The drilling reports show the wellhead equipment was off the well that day, so there was no instrument to read.",
  no_gauge: "The drilling reports show the downhole gauge wasn't connected that day.",
  annulus_opened: "The drilling reports show that the tubing, the well's inner pipe, had been pulled. There was no closed space left around it to measure.",
  flow_not_booked: "The drilling reports describe the well flowing that day, but the file has no hours on stream.",
};

/** The readings to set beside each one: the ones that move with it when the well changes. */
export const BESIDE: Record<string, string[]> = {
  dhp: ["whp", "oil", "wi"],
  dht: ["dhp", "whp"],
  whp: ["wht", "dhp", "wi"],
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
  shut_in: "Shut in: closed, with nothing flowing",
  before_start: "Not yet producing",
  empty_row: "Nothing recorded",
  no_row: "No entry in the file",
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
