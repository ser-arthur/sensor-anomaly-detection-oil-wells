import { describe, expect, it } from "vitest";
import {
  HANDLE,
  STOPS,
  dayOf,
  exploreHash,
  flaggedOf,
  foldButton,
  isoOf,
  niceStep,
  parseHash,
  reasonsAt,
  roleText,
  ruleParts,
  rulesOf,
  runs,
  settle,
  snippetSeries,
  stepStop,
  summarise,
  trustAt,
  valueAt,
  wellsText,
} from "./model";
import type { Field, Series } from "./types";

const field = {
  trust: ["valid", "allocated", "suspect", "from_failed_input", "failed", "missing", "not_fitted"],
  reason_sets: ["", "held_value", "failed_gauge", "dropout"],
  reasons: {
    held_value: { rule: "R3", trust: "suspect", text: "" },
    failed_gauge: { rule: "R1", trust: "failed", text: "" },
    dropout: { rule: "R2", trust: "failed", text: "" },
  },
} as unknown as Field;

// Six days of one well: two valid days, two held, then two failed; the events layer fails day 1.
const series: Series = {
  start: "2010-10-10",
  days: 6,
  channels: {
    dhp: { v: [250, 251, 251, 251, 0, 0], t: "002244", r: [0, 0, 1, 1, 2, 2] },
    whp: { v: [30, null, 31, 0, 31, 31], t: "050400", r: [0, 0, 0, 3, 0, 0] },
  },
  events_diff: [["dhp", 1, 4, 3]],
};

describe("dates", () => {
  it("counts days from the start of a series, across a leap day", () => {
    expect(dayOf("2010-10-10", "2010-10-12")).toBe(2);
    expect(dayOf("2016-02-28", "2016-03-01")).toBe(2);
    expect(isoOf("2016-02-28", 2)).toBe("2016-03-01");
  });
});

describe("trust", () => {
  it("reads each day's trust, reasons and value", () => {
    expect(trustAt(field, series, "dhp", 2, false)).toBe("suspect");
    expect(reasonsAt(field, series, "dhp", 4, false)).toEqual(["failed_gauge"]);
    expect(valueAt(series, "whp", 1)).toBeNull();
  });

  it("treats days outside the series and unknown channels as missing", () => {
    expect(trustAt(field, series, "dhp", -1, false)).toBe("missing");
    expect(trustAt(field, series, "dhp", 6, false)).toBe("missing");
    expect(trustAt(field, series, "gas", 0, false)).toBe("missing");
    expect(reasonsAt(field, series, "gas", 0, false)).toEqual([]);
  });

  it("applies the events layer only when it is on", () => {
    expect(trustAt(field, series, "dhp", 1, false)).toBe("valid");
    expect(trustAt(field, series, "dhp", 1, true)).toBe("failed");
    expect(reasonsAt(field, series, "dhp", 1, true)).toEqual(["dropout"]);
  });

  it("counts readings with a value by trust", () => {
    const s = summarise(field, series, ["dhp", "whp"], false);
    expect(s).toEqual({ valid: 6, suspect: 2, failed: 3 });
    expect(flaggedOf(s)).toBe(5);
  });
});

describe("runs", () => {
  it("joins consecutive days flagged the same way, in date order", () => {
    const found = runs(field, series, ["dhp", "whp"], false);
    expect(found.map((r) => [r.channel, r.trust, r.from, r.to])).toEqual([
      ["dhp", "suspect", 2, 3],
      ["whp", "failed", 3, 3],
      ["dhp", "failed", 4, 5],
    ]);
    expect(rulesOf(field, found[0].reasons)).toEqual(["R3"]);
  });

  it("splits a run where the events layer changes a day", () => {
    const found = runs(field, series, ["dhp"], true);
    expect(found.map((r) => [r.trust, r.from, r.to])).toEqual([
      ["failed", 1, 1],
      ["suspect", 2, 3],
      ["failed", 4, 5],
    ]);
  });
});

describe("snippets", () => {
  it("make a stretch of a well into a series of its own", () => {
    const s = snippetSeries({ key: "x", well: "F-12", channel: "dhp", start: "2010-10-11", end: "2010-10-13", v: [1, 2, 3], t: "000", r: [0, 0, 0] });
    expect(s.days).toBe(3);
    expect(trustAt(field, s, "dhp", 2, true)).toBe("valid");
  });
});

describe("links", () => {
  it("reads a link to a reading, with a space in the well's name", () => {
    expect(parseHash("#explore/F-15%20D/dht/2016-07-10")).toEqual({
      view: "explore",
      well: "F-15 D",
      channel: "dht",
      date: "2016-07-10",
      events: false,
    });
    expect(parseHash(exploreHash("F-14", "whp", "2008-05-14", true)).events).toBe(true);
  });

  it("ignores a date that is not a date, and an unknown view", () => {
    expect(parseHash("#explore/F-12/dhp/soon").date).toBeUndefined();
    expect(parseHash("#nowhere").view).toBe("overview");
    expect(parseHash("").view).toBe("overview");
    expect(parseHash("#rules/R3")).toEqual({ view: "rules", section: "R3" });
  });
});

describe("axis and labels", () => {
  it("picks round steps", () => {
    expect(niceStep(400, 4)).toBe(100);
    expect(niceStep(58, 4)).toBe(20);
    expect(niceStep(0.9, 3)).toBeCloseTo(0.5);
  });

  it("names each well's role", () => {
    expect(roleText("F-12", "Producer")).toBe("Producer");
    expect(roleText("F-4", "Water injector")).toBe("Water injector");
    expect(roleText("F-5", "Water injector, then a producer from April 2016")).toBe("Injector, then producer");
  });
});

describe("rule codes in text", () => {
  it("splits out each code from R1 to R13 and E1 to E4, keeping the text between", () => {
    expect(ruleParts("R13 caught 70 of 96, R3's flags held, R1 and E4 too. R14, ER1 and R0 stay text.")).toEqual([
      { code: "R13" },
      " caught 70 of 96, ",
      { code: "R3" },
      "'s flags held, ",
      { code: "R1" },
      " and ",
      { code: "E4" },
      " too. R14, ER1 and R0 stay text.",
    ]);
  });

  it("gives back text with no code whole", () => {
    expect(ruleParts("Every planted fault of five kinds was caught.")).toEqual(["Every planted fault of five kinds was caught."]);
  });
});

describe("wells by role", () => {
  it("counts Volve's wells, with F-5 as the well that did both", () => {
    const roles = [
      ...Array<string>(5).fill("Producer"),
      "Water injector, then a producer from April 2016",
      "Water injector",
    ];
    expect(wellsText(roles)).toBe("5 produce oil, 1 pumps water in, 1 did both");
  });

  it("uses the singular for one well and leaves out a role no well has", () => {
    expect(wellsText(["Producer", "Water injector", "Water injector"])).toBe("1 produces oil, 2 pump water in");
    expect(wellsText(["Producer", "Producer"])).toBe("2 produce oil");
  });
});

describe("the button that opens the calculated readings on the health map", () => {
  it("says Show or Hide on a wide screen", () => {
    expect(foldButton(4, true, false)).toEqual({ text: "Show 4", chevron: null, name: "Show 4 calculated readings" });
    expect(foldButton(4, false, false)).toEqual({ text: "Hide", chevron: null, name: "Hide 4 calculated readings" });
  });

  it("is the count and a chevron on phones, so it stays inside the label column", () => {
    expect(foldButton(4, true, true)).toEqual({ text: "4", chevron: "chev-r", name: "Show 4 calculated readings" });
    expect(foldButton(3, false, true)).toEqual({ text: "3", chevron: "chev-d", name: "Hide 3 calculated readings" });
  });

  it("has a name that contains the words on the button, for voice control", () => {
    const states = [true, false].flatMap((folded) => [true, false].map((onPhone) => foldButton(4, folded, onPhone)));
    expect(states).toHaveLength(4);
    expect(states.filter((b) => !b.name.includes(b.text))).toEqual([]);
  });
});

describe("the reading's drawer", () => {
  const heights = [88, 279, 550];

  it("comes to rest at the nearest stop when it is let go slowly", () => {
    const cases: [number, string][] = [[88, "peek"], [180, "peek"], [190, "half"], [279, "half"], [410, "half"], [420, "full"], [550, "full"]];
    expect(cases).toHaveLength(7);
    for (const [height, stop] of cases) expect(settle(height, 0, heights)).toBe(stop);
  });

  it("goes on to the next stop when it is flicked, and stays at either end", () => {
    const cases: [number, number, string][] = [
      [100, 1, "half"],
      [300, 1, "full"],
      [550, 1, "full"],
      [540, -1, "half"],
      [270, -1, "peek"],
      [88, -1, "peek"],
    ];
    expect(cases).toHaveLength(6);
    for (const [height, speed, stop] of cases) expect(settle(height, speed, heights)).toBe(stop);
  });

  it("moves one stop at a time from the keyboard", () => {
    expect(STOPS.map((stop) => stepStop(stop, 1))).toEqual(["half", "full", "full"]);
    expect(STOPS.map((stop) => stepStop(stop, -1))).toEqual(["peek", "peek", "half"]);
  });

  it("has a handle that always leads to another stop, with a name that says which way", () => {
    expect(STOPS).toHaveLength(3);
    for (const stop of STOPS) {
      const up = STOPS.indexOf(HANDLE[stop].to) - STOPS.indexOf(stop);
      expect(up).not.toBe(0);
      expect(HANDLE[stop].name).toMatch(up > 0 ? /^Open / : /^Lower /);
    }
  });
});
