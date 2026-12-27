import { describe, expect, it } from "vitest";
import { atDay, C, changeMarks, dayAt, indexTop, strip, ticks, tickText, wellRow, type Scale } from "./draw";
import { dayOf, niceStep } from "./model";
import { drawing, field, wells } from "./testdata";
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

  it("always name a year, and stand far enough apart to read", () => {
    let checked = 0;
    for (const days of [26, 60, 120, 200, 300, 450, 900, 3000]) {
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
    expect(checked).toBe(120);
  });
});

describe("the values on an axis", () => {
  it("have as many decimals as their step needs", () => {
    const cases: [number, number, string][] = [[150, 50, "150"], [2.5, 0.5, "2.5"], [1, 0.5, "1.0"], [0.25, 0.05, "0.25"], [0, 0.5, "0"], [1500, 500, "1,500"]];
    expect(cases).toHaveLength(6);
    for (const [value, step, text] of cases) expect(tickText(value, step)).toBe(text);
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
    for (const values of own) expect(values.filter((v) => v <= indexTop(values)).length / values.length).toBeGreaterThan(0.97);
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

describe("a strip", () => {
  // Fifty days on a strip 100 pixels wide: a gauge that passes, is suspect for one day, passes, and then fails.
  const label = (day: number): Trust => (day === 10 ? "suspect" : day >= 40 ? "failed" : "valid");

  it("is a thin line where the reading passed, and a tall mark at least two pixels wide where it is flagged", () => {
    const { g, boxes } = drawing();
    strip(g, over(50, 100), label, 20, 14);
    expect(boxes.map((b) => [b.colour, b.x, Math.round(b.w), b.h])).toEqual([
      ["t-valid", 0, 20, 3],
      ["t-valid", 22, 58, 3],
      ["t-suspect", 20, 2, 14],
      ["t-failed", 80, 20, 14],
    ]);
    const { g: far, boxes: small } = drawing();
    strip(far, over(3000, 300), (day) => (day === 1500 ? "failed" : "valid"), 20, 14);
    expect(small.filter((b) => b.colour === "t-failed").map((b) => b.w)).toEqual([2]);
  });

  it("isn't cut where the file leaves out a date too narrow to see", () => {
    const { g, boxes } = drawing();
    strip(g, over(1000, 500), (day) => (day % 100 === 50 ? "missing" : "valid"), 20, 14);
    expect(boxes).toHaveLength(1);
  });

  it("marks a real change on a reading that passed in blue", () => {
    const { g, boxes } = drawing();
    strip(g, over(50, 100), () => "valid", 20, 14, 3, (day) => day >= 5 && day <= 7);
    expect(boxes.filter((b) => b.h === 14).map((b) => [b.colour, b.x, b.w])).toEqual([["t-change", 10, 6]]);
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
    return Math.max(0, ...marks(name, colour).filter((b) => x >= b.x && x <= b.x + b.w).map((b) => b.h / TALL));
  };

  it("holds every mark on the line, wide enough to see and no taller than its row", () => {
    const flags = rows.flatMap(({ boxes }) => boxes.filter((b) => ["t-failed", "t-suspect"].includes(b.colour)));
    expect(rows).toHaveLength(7);
    expect(flags.length).toBeGreaterThan(100);
    expect(flags.filter((b) => b.w < 2 || b.h < 4 || b.y + b.h > BASE + 1e-9 || b.y < BASE - TALL - 1e-9)).toEqual([]);
  });

  it("is a low band for one failed gauge, and a spike for a stopped recording system", () => {
    for (const day of ["2010-10-12", "2012-06-01", "2016-06-01"]) expect(share("F-12", "t-failed", day), day).toBeCloseTo(2 / 7);
    expect(share("F-12", "t-failed", "2010-10-01")).toBe(0);
    expect(["F-14", "F-15 D"].map((name) => share(name, "t-suspect", "2014-08-23"))).toEqual([6, 6].map((n) => expect.closeTo(n / 7)));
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
    expect(boxes.map((b) => [b.x, b.w])).toEqual([[0, 10], [49.5, 2], [95, 5]]);
  });
});
