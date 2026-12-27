import { describe, expect, it } from "vitest";
import { daysAround, showsOf } from "./alarms";
import { aimed, apart, atDay, beyondAxis, C, changeMarks, dayAt, history, indexTop, line, outings, stepFor, ticks, tickText, wellRow, type Aim, type Scale } from "./draw";
import { dayOf, niceStep, trustAt } from "./model";
import { dayIn, drawing, field, well, wells } from "./testdata";
import type { Trust } from "./types";

const over = (days: number, width: number): Scale => ({ lo: 0, hi: days - 1, x0: 0, x1: width });
const labels = (from: string, to: string, width: number) => ticks(from, { lo: 0, hi: dayOf(from, to), x0: 0, x1: width }).map(([, text]) => text);

// Each colour is drawn under its own name, so a drawing can be read back.
for (const name of ["hair-2", "t-valid", "t-allocated", "t-suspect", "t-failed", "t-change"]) C[name] = name;

describe("the labels on a time axis", () => {
  it("are years for a long stretch", () => {
    expect(labels("2008-02-12", "2016-09-17", 900)).toEqual(["2009", "2010", "2011", "2012", "2013", "2014", "2015", "2016"]);
  });

  it("are months for a shorter one, with a year on the first and on January", () => {
    expect(labels("2010-07-20", "2011-02-01", 600)).toEqual(["Aug 2010", "Sept", "Oct", "Nov", "Dec", "Jan 2011"]);
    expect(labels("2012-03-10", "2012-07-20", 500)).toEqual(["Apr 2012", "May", "Jun", "Jul"]);
  });

  it("carry the new year on its first label when January has no room", () => {
    expect(labels("2010-03-20", "2011-06-01", 200)).toEqual(["Apr 2010", "Oct", "Apr 2011"]);
  });

  it("are days for a few weeks", () => {
    expect(labels("2016-06-16", "2016-07-12", 480)).toEqual(["22 Jun 2016", "1 Jul", "8 Jul"]);
    expect(labels("2015-12-18", "2016-01-12", 480)).toEqual(["22 Dec 2015", "1 Jan 2016", "8 Jan"]);
  });

  it("are each day of a week, where there is room for them", () => {
    expect(labels("2010-10-08", "2010-10-15", 900)).toEqual(["8 Oct 2010", "9 Oct", "10 Oct", "11 Oct", "12 Oct", "13 Oct", "14 Oct", "15 Oct"]);
    expect(labels("2010-10-08", "2010-10-15", 300)).toEqual(["8 Oct 2010", "11 Oct", "13 Oct", "15 Oct"]);
  });

  it("always name a year, and stand far enough apart to read", () => {
    let checked = 0;
    for (const days of [8, 26, 60, 120, 200, 300, 450, 900, 3000]) {
      for (const width of [240, 320, 480, 640, 1000]) {
        for (const start of ["2009-12-20", "2012-02-10", "2014-06-16"]) {
          const scale = over(days, width);
          const all = ticks(start, scale);
          const where = `${start}, ${days} days, ${width}px`;
          expect(all.some(([, text]) => /\d{4}$/.test(text)), where).toBe(true);
          // Where each label starts and ends, at seven pixels a character and kept inside the left edge.
          const places = all.map(([day, text]) => {
            const x = Math.max(atDay(scale, day), text.length * 3.5);
            return [x - text.length * 3.5, x + text.length * 3.5];
          });
          expect(places.slice(1).every(([from], i) => from - places[i][1] >= 10 - 1e-9), where).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBe(135);
  });
});

describe("the values on an axis", () => {
  it("have as many decimals as their step needs", () => {
    const cases: [number, number, string][] = [[150, 50, "150"], [2.5, 0.5, "2.5"], [1, 0.5, "1.0"], [0.25, 0.05, "0.25"], [0, 0.5, "0"], [1500, 500, "1,500"]];
    expect(cases).toHaveLength(6);
    for (const [value, step, text] of cases) expect(tickText(value, step)).toBe(text);
  });

  it("count in thousands on an axis that runs past ten thousand", () => {
    expect([0, 50_000, 250_000].map((value) => tickText(value, 50_000, 260_000))).toEqual(["0", "50k", "250k"]);
    expect([2500, 12_500].map((value) => tickText(value, 2500, 13_000))).toEqual(["2.5k", "12.5k"]);
    expect(tickText(2500, 2500, 9000)).toBe("2,500");
  });

  it("are at least two, on an axis that starts and ends anywhere", () => {
    let checked = 0;
    for (const lines of [1, 2, 3, 4]) {
      for (let low = -3; low < 400; low += 7.3) {
        for (const span of [0.04, 0.7, 3, 11, 48, 260]) {
          const [bot, top] = [low - span * 0.05, low + span * 1.05];
          const step = stepFor([bot, top], span, lines);
          expect(Math.floor(top / step + 1e-9) - Math.ceil(bot / step - 1e-9) + 1, `${low} to ${low + span}, ${lines} asked for`).toBeGreaterThan(1);
          checked++;
        }
      }
    }
    expect(checked).toBe(1344);
  });

  it("are all different, whatever the size of the readings", () => {
    let checked = 0;
    for (let largest = 0.02; largest < 5000; largest *= 1.07) {
      const step = niceStep(largest, 4);
      const texts = Array.from({ length: Math.floor(largest / step) + 1 }, (_, i) => tickText(i * step, step));
      expect(new Set(texts).size, String(largest)).toBe(texts.length);
      checked++;
    }
    expect(checked).toBeGreaterThan(150);
  });
});

describe("the axis of a productivity index", () => {
  it("ends at the largest value, unless a few days run far above the rest", () => {
    const steady = Array.from({ length: 200 }, (_, i) => 80 + (i % 20));
    expect(indexTop(steady)).toBe(99);
    expect(indexTop([...steady, 900, 1200])).toBeCloseTo(1.25 * 99);
  });

  it("leaves nearly all of each well's record on the chart", () => {
    const own = wells.filter((w) => w.channels.index).map((w) => w.channels.index.v.filter((v) => v != null));
    expect(own).toHaveLength(5);
    for (const values of own) {
      const top = indexTop(values);
      expect(values.filter((v) => v <= top).length / values.length).toBeGreaterThan(0.97);
    }
  });
});

describe("a day on screen", () => {
  it("is found again from any point on it", () => {
    const scale: Scale = { lo: 100, hi: 465, x0: 128, x1: 1128 };
    const days = Array.from({ length: 366 }, (_, i) => 100 + i);
    expect(days.filter((day) => dayAt(scale, atDay(scale, day + 0.5)) !== day)).toEqual([]);
    expect([0, 5000].map((x) => dayAt(scale, x))).toEqual([100, 465]);
  });
});

describe("the day that a pointer is meant for", () => {
  // Eight years on 800 pixels, nearly four days to a pixel. The line stands at a height of 100, and falls to 180 on one day.
  const years: Scale = { lo: 0, hi: 2999, x0: 46, x1: 846 };
  const dip = 1500;
  const x = atDay(years, dip + 0.5);
  const on = (s: Scale, at: [number, number], aim: Partial<Aim> = {}) => aimed(s, { x: at[0], y: at[1] }, { point: (day) => (day === dip ? 180 : 100), held: () => true, flagged: () => false, ...aim });

  it("is the one whose point is closest, so that the foot of a dip can be read", () => {
    for (const off of [-3, -1, 0, 2, 3]) expect(on(years, [x + off, 178]), String(off)).toBe(dip);
    // Along the line the day is the one under the pointer, and farther from the dip its foot is out of reach.
    for (const off of [2, 40, -200]) expect(on(years, [x + off, 100]), String(off)).toBe(dayAt(years, x + off));
    expect(on(years, [x + 12, 178])).not.toBe(dip);
  });

  it("is the day under the pointer where days are wide, whatever is beside it", () => {
    const month: Scale = { lo: dip - 15, hi: dip + 15, x0: 46, x1: 846 };
    for (const day of [dip - 1, dip, dip + 1]) for (const y of [20, 100, 178]) expect(on(month, [atDay(month, day + 0.5) + 6, y], { flagged: (d) => d === dip })).toBe(day);
  });

  it("is a flagged day close by, or else one with a value, where the pointer is away from every point", () => {
    const flagged = (day: number) => day === dip + 7;
    expect(on(years, [x, 20], { flagged })).toBe(dip + 7);
    expect(on(years, [x, 20])).toBe(dip);
    expect(on(years, [x, 20], { held: (day) => day % 10 === 3 })).toBe(dip + 3);
    expect(on(years, [x, 20], { held: () => false })).toBe(dip);
  });

  it("is on the chart, wherever the pointer goes", () => {
    const [first, last] = [on(years, [-500, 100]), on(years, [5000, 100])];
    // The first and the last pixel hold a few days each.
    expect([first, last]).toEqual([0, 2996]);
  });
});

describe("a line that runs out of its chart", () => {
  const axis = { bot: 10, top: 20 };

  it("leaves by the top or the bottom", () => {
    expect([25, 20, 15, 10, 5].map((value) => beyondAxis(value, axis))).toEqual(["top", null, null, null, "bot"]);
  });

  it("has the furthest value of each stretch outside named, and a day with no value doesn't end one", () => {
    const values = [15, 22, 25, null, 24, 15, 5, 3, 30, 15, 8];
    expect(outings((day) => values[day], axis, { lo: 0, hi: values.length - 1 })).toEqual([
      { end: "top", day: 2, value: 25 },
      { end: "bot", day: 7, value: 3 },
      { end: "top", day: 8, value: 30 },
      { end: "bot", day: 10, value: 8 },
    ]);
    expect(outings(() => 15, axis, { lo: 0, hi: 50 })).toEqual([]);
    expect(outings(() => null, axis, { lo: 0, hi: 50 })).toEqual([]);
  });

  it("has its furthest value written beside an arrow, clear of the line and of the picked day", () => {
    let [left, written] = [0, 0];
    const covered: string[] = [];
    for (const w of wells) {
      for (const a of w.alarms) {
        const [lo, hi] = daysAround(w, a);
        for (const channel of showsOf(a).filter((c) => field.channels[c].unit === "bar" && w.channels[c])) {
          for (const width of [300, 520, 1060]) {
            const s = { lo, hi, x0: 46, x1: 46 + width };
            const { g, words } = drawing();
            const upright = atDay(s, a.raised + 0.5);
            const chart = { top: 0, height: 60, lines: 2, fit: (day: number) => field.contexts[w.context[day]] === "flowing", upright };
            const { bot, top } = line(g, field, w, channel, s, false, chart);
            const values = w.channels[channel].v;
            const label = (day: number) => trustAt(field, w, channel, day, false);
            left += new Set(outings((day) => (label(day) === "valid" ? values[day] : null), { bot, top }, s).map(({ end }) => end)).size;
            // The height of the line at a place, also where it is out of the chart. The chart keeps six pixels free at the top and the bottom.
            const height = (value: number) => 6 + (1 - (value - bot) / (top - bot)) * 48;
            const solid = (day: number) => values[day] != null && !["failed", "not_fitted", "from_failed_input"].includes(label(day));
            for (const { text, x, y } of words.filter((word) => word.x > s.x0)) {
              written++;
              const under = (px: number, py: number) => px > x && px < x + text.length * 7 && py > y - 9 && py < y;
              let hidden = upright > x && upright < x + text.length * 7;
              for (let day = lo; day < hi; day++) {
                if (!solid(day) || !solid(day + 1)) continue;
                const [from, to] = [day, day + 1].map((d) => [atDay(s, d + 0.5), height(values[d]!)]);
                for (let part = 0; part <= 1; part += 0.02) hidden ||= under(from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part);
              }
              if (hidden) covered.push([w.name, a.raised, channel, width, text].join(" "));
            }
          }
        }
      }
    }
    expect(covered).toEqual([]);
    expect(left).toBeGreaterThan(60);
    // Where the line leaves no room for it, the arrow stands alone.
    expect(written / left).toBeGreaterThan(0.75);
  });
});

describe("the axis of a reading", () => {
  /** Draws a reading over some dates, and gives back its axis and the texts on it. */
  const drawn = (name: string, channel: string, from: string, to: string, fit?: (day: number) => boolean) => {
    const w = well(name);
    const { g, words } = drawing();
    const on = line(g, field, w, channel, { lo: dayIn(w, from), hi: dayIn(w, to), x0: 46, x1: 800 }, false, { top: 0, height: 200, fit });
    return { ...on, words: words.map(({ text }) => text) };
  };

  it("follows the days of full flow, where a closed well would leave no room to see them", () => {
    const w = well("F-14");
    const flowing = (day: number) => field.contexts[w.context[day]] === "flowing";
    const [all, fitted] = [undefined, flowing].map((fit) => drawn("F-14", "dhp", "2014-04-01", "2014-07-01", fit));
    expect(all.top - all.bot).toBeGreaterThan(50);
    expect(fitted.top - fitted.bot).toBeLessThan(20);
    const passed = (day: number) => flowing(day) && trustAt(field, w, "dhp", day, false) === "valid";
    const values = Array.from({ length: 92 }, (_, i) => dayIn(w, "2014-04-01") + i).filter(passed).map((day) => w.channels.dhp.v[day]!);
    expect(values.length).toBeGreaterThan(60);
    expect(values.filter((v) => v < fitted.bot || v > fitted.top)).toEqual([]);
  });

  it("says how far the pressure of a closed well goes beyond it, and nothing of a faulty one", () => {
    const flowing = (name: string) => (day: number) => field.contexts[well(name).context[day]] === "flowing";
    // F-11 was closed from 20 to 24 August 2014, and its pressure rose to 302.85 bar.
    const shut = drawn("F-11", "dhp", "2014-07-01", "2014-10-15", flowing("F-11"));
    expect(shut.top).toBeLessThan(302);
    expect(shut.words).toContain("303");
    // On F-14 the gauge gave too low a pressure on some days of April 2009, which are flagged.
    const low = drawn("F-14", "dhp", "2009-03-15", "2009-05-15", flowing("F-14"));
    const w = well("F-14");
    const least = Math.min(...Array.from({ length: 60 }, (_, i) => dayIn(w, "2009-03-15") + i).filter((day) => trustAt(field, w, "dhp", day, false) === "suspect").map((day) => w.channels.dhp.v[day]!));
    expect(least).toBeLessThan(low.bot);
    expect(low.words).not.toContain(String(Math.round(least)));
  });

  it("starts at zero for a volume, for productivity and where a gauge failed", () => {
    expect(["oil", "index", "dhp"].map((channel) => drawn("F-12", channel, "2010-08-01", "2010-12-01").bot)).toEqual([0, 0, 0]);
    expect(drawn("F-12", "whp", "2010-10-01", "2010-11-01").bot).toBeGreaterThan(50);
  });

  it("is the one of the well's whole record where the days hold nothing but zeros", () => {
    const record = (name: string, channel: string) => {
      const w = well(name);
      return Math.max(...w.channels[channel].v.map((v, day) => (v != null && trustAt(field, w, channel, day, false) !== "failed" ? v : 0)));
    };
    // The gauge at the bottom of F-12 had failed by then, so the days after it are seen against what it read before.
    const failed = drawn("F-12", "dhp", "2012-01-01", "2012-07-01");
    expect(record("F-12", "dhp")).toBeGreaterThan(300);
    expect([failed.bot, failed.top / record("F-12", "dhp"), failed.words]).toEqual([0, expect.closeTo(1.05, 5), ["0", "100", "200", "300"]]);
    // F-11 was closed on these days, and nothing flowed from it.
    const w = well("F-11");
    const days = Array.from({ length: 5 }, (_, i) => dayIn(w, "2014-08-20") + i);
    expect(days.map((day) => w.channels.oil.v[day])).toEqual([0, 0, 0, 0, 0]);
    const closed = drawn("F-11", "oil", "2014-08-20", "2014-08-24");
    expect([closed.bot, closed.top / record("F-11", "oil")]).toEqual([0, expect.closeTo(1.05, 5)]);
    // One day with oil is enough for a scale of its own.
    expect(drawn("F-11", "oil", "2014-08-20", "2014-08-26").top).not.toBeCloseTo(closed.top, 0);
  });

  it("is left out, with nothing on it, where the reading has no values", () => {
    // Productivity can't be worked out without a gauge at the bottom.
    const { empty, words } = drawn("F-12", "index", "2012-01-01", "2012-07-01");
    expect([empty, words]).toEqual([true, []]);
    expect(drawn("F-12", "dhp", "2011-01-01", "2012-01-01").empty).toBe(false);
  });
});

describe("the record of a reading in small", () => {
  // Fifty days on a picture 50 pixels wide: a gauge that passes, is suspect for one day, passes, and then fails.
  const label = (day: number): Trust => (day === 10 ? "suspect" : day >= 40 ? "failed" : "valid");
  const marks = (width: number, days: number, trust: (day: number) => Trust) => {
    const { g, boxes } = drawing();
    history(g, width, 14, days, trust);
    const [under, ...rest] = boxes;
    expect(under).toEqual({ colour: "hair-2", x: 0, y: 13, w: width, h: 1 });
    return rest;
  };

  it("is a thin line where the reading passed, and a tall mark where it is flagged", () => {
    const all = marks(50, 50, label);
    expect(all).toHaveLength(50);
    expect(all.map((b) => [b.colour, b.h])).toEqual(Array.from({ length: 50 }, (_, day) => (day === 10 ? ["t-suspect", 14] : day >= 40 ? ["t-failed", 14] : ["t-valid", 2])));
    expect(all.filter((b) => b.y + b.h !== 14 || b.w !== 1)).toEqual([]);
  });

  it("keeps one flagged day in eight years tall enough to see", () => {
    const flagged = marks(48, 3000, (day) => (day === 1500 ? "failed" : "valid")).filter((b) => b.colour === "t-failed");
    expect(flagged.map((b) => [b.x, b.h])).toEqual([[24, 6]]);
  });

  it("stands the suspect days of a pixel on its failed ones, as tall as their share", () => {
    const [red, amber] = marks(1, 14, (day) => (day < 4 ? "failed" : day < 10 ? "suspect" : "valid"));
    expect([red.colour, red.y, red.h]).toEqual(["t-failed", 10, 4]);
    expect([amber.colour, amber.y, amber.h]).toEqual(["t-suspect", 4, 6]);
  });

  it("leaves only a faint line where the file holds nothing", () => {
    expect(marks(50, 50, (day) => (day < 25 ? "missing" : "not_fitted"))).toEqual([]);
  });
});

describe("a well's line on the health map", () => {
  const TALL = 40;
  const BASE = 100;
  const rows = field.wells.map((w) => {
    const { g, boxes } = drawing();
    const scale = over(w.days, 1000);
    wellRow(g, scale, 0, w, BASE, TALL);
    return { w, scale, boxes };
  });
  const row = (name: string) => rows.find(({ w }) => w.name === name)!;
  const marks = (name: string, colour: string) => row(name).boxes.filter((b) => b.colour === colour);
  /** The part of the row's height that the marks of one colour cover on a day. */
  const share = (name: string, colour: string, iso: string) => {
    const { w, scale } = row(name);
    const x = atDay(scale, dayOf(w.start, iso) + 0.5);
    // The edges of a mark stand on the closest pixels, so up to half a pixel away.
    return Math.max(0, ...marks(name, colour).filter((b) => x >= b.x - 0.5 && x <= b.x + b.w + 0.5).map((b) => b.h / TALL));
  };
  /** Some readings of seven as a share of the row's height, to the closest pixel. */
  const of7 = (n: number) => Math.round((n * TALL) / 7) / TALL;

  it("holds every mark on the line, wide enough to see and no taller than its row", () => {
    const flags = rows.flatMap(({ boxes }) => boxes.filter((b) => ["t-failed", "t-suspect"].includes(b.colour)));
    expect(rows).toHaveLength(7);
    expect(flags.length).toBeGreaterThan(100);
    expect(flags.filter((b) => b.w < 2 || b.h < 4 || b.y + b.h > BASE + 1e-9 || b.y < BASE - TALL - 1e-9)).toEqual([]);
  });

  it("is a low band for one failed gauge, and a spike for a stopped recording system", () => {
    for (const day of ["2010-10-12", "2012-06-01", "2016-06-01"]) expect(share("F-12", "t-failed", day), day).toBeCloseTo(of7(2));
    expect(share("F-12", "t-failed", "2010-10-01")).toBe(0);
    expect(["F-14", "F-15 D"].map((name) => share(name, "t-suspect", "2014-08-23"))).toEqual([6, 6].map((n) => expect.closeTo(of7(n))));
  });

  it("carries the days the well was closed under it, in blue", () => {
    for (const { w, boxes, scale } of rows) {
      const blue = boxes.filter((b) => b.colour === "t-change");
      expect(blue, w.name).toHaveLength(w.closed.length);
      expect(blue.every((b) => b.y > BASE && b.w >= 2 && b.x >= scale.x0 && b.x + b.w <= scale.x1 + 1), w.name).toBe(true);
    }
  });

  it("leaves out what falls outside the days on screen", () => {
    const { g, boxes } = drawing();
    changeMarks(g, { lo: 100, hi: 199, x0: 0, x1: 100 }, [[0, 50], [90, 109], [150, 150], [195, 300], [400, 410]], 0, 5);
    expect(boxes.map((b) => [b.x, b.w])).toEqual([[0, 10], [50, 2], [95, 5]]);
  });
});

describe("circles that stand close together", () => {
  it("move apart around the middle of where they were, and leave the others where they are", () => {
    expect(apart([10, 16, 60], 10)).toEqual([8, 18, 60]);
    expect(apart([10, 10, 10], 9)).toEqual([1, 10, 19]);
    // The first two push the third along.
    expect(apart([10, 12, 21], 9).map((x) => Math.round(x * 10) / 10)).toEqual([5.3, 14.3, 23.3]);
  });

  it("stay where they are when there is room between them", () => {
    expect(apart([4, 20, 40], 9)).toEqual([4, 20, 40]);
    expect(apart([], 9)).toEqual([]);
  });

  it("are never closer than that on any well, on a phone or a wide screen", () => {
    let seen = 0;
    for (const w of wells) {
      const alarms = w.alarms.map((a) => a.raised).sort((a, b) => a - b);
      for (const width of [220, 281, 650]) {
        const places = apart(alarms.map((day) => atDay(over(w.days, width), day + 0.5)), 9);
        for (const [i, x] of places.entries()) {
          if (i) expect(x - places[i - 1]).toBeGreaterThan(8.999);
          // A circle moves by less than its own width.
          expect(Math.abs(x - atDay(over(w.days, width), alarms[i] + 0.5)), `${w.name} at ${width}`).toBeLessThan(7);
          seen++;
        }
      }
    }
    expect(seen).toBe(3 * 28);
  });
});

describe("a block of colour on a screen of any sharpness", () => {
  const SCREENS = [1, 1.25, 1.5, 2, 2.625, 3];
  /** Whether a place on the page is the edge of a pixel of the screen. */
  const onEdge = (at: number, k: number) => Math.abs(at * k - Math.round(at * k)) < 1e-6;
  const F12 = well("F-12");
  const s: Scale = { lo: 0, hi: F12.days - 1, x0: 46, x1: 901 };

  it("starts and ends on a whole pixel, so that no seam shows between two of them", () => {
    let checked = 0;
    for (const k of SCREENS) {
      const map = drawing(k);
      wellRow(map.g, s, 0, field.wells[0], 100, 40);
      const small = drawing(k);
      history(small.g, 180, 14, F12.days, (day) => trustAt(field, F12, "dhp", day, false));
      const volumes = drawing(k);
      line(volumes.g, field, F12, "oil", s, false, { top: 0, height: 120, labels: "none" });
      const flags = map.boxes.filter((b) => b.colour !== "t-valid");
      for (const b of [...flags, ...small.boxes.slice(1), ...volumes.boxes]) {
        if (!onEdge(b.x, k) || !onEdge(b.x + b.w, k)) throw new Error(`At ${k}, a block of ${b.colour} runs from ${b.x} to ${b.x + b.w}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(6000);
  });

  it("meets the next one in the record of a reading in small, over its whole width", () => {
    for (const k of SCREENS) {
      const { g, boxes } = drawing(k);
      history(g, 180, 14, 1800, (day) => (day % 30 ? "valid" : "failed"));
      const columns = boxes.slice(1);
      expect(columns[0].x, String(k)).toBe(0);
      expect(columns.slice(1).filter((b, i) => Math.abs(b.x - (columns[i].x + columns[i].w)) > 1e-6), String(k)).toEqual([]);
      const last = columns[columns.length - 1];
      expect(180 - (last.x + last.w), String(k)).toBeLessThan(1);
    }
  });

  it("leaves a gap of one pixel between two days, where each has a bar of its own", () => {
    for (const k of SCREENS) {
      const { g, boxes } = drawing(k);
      const from = dayIn(F12, "2009-08-01");
      line(g, field, F12, "oil", { lo: from, hi: from + 29, x0: 46, x1: 400 }, false, { top: 0, height: 120, labels: "none" });
      expect(boxes.length, String(k)).toBeGreaterThan(20);
      const gaps = boxes.slice(1).map((b, i) => Math.round((b.x - boxes[i].x - boxes[i].w) * k)).filter((gap) => gap < 5 * k);
      expect(new Set(gaps), String(k)).toEqual(new Set([Math.round(k)]));
    }
  });
});
