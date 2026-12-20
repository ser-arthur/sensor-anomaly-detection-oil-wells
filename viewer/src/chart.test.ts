import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ticks } from "./chart";
import { dayOf } from "./model";

const labels = (from: string, to: string, width: number) => ticks(from, 0, dayOf(from, to), width).map(([, text]) => text);

describe("the labels on a time axis", () => {
  beforeEach(() => vi.stubGlobal("innerWidth", 1280));
  afterEach(() => vi.unstubAllGlobals());

  it("are years for a long stretch", () => {
    expect(labels("2008-02-12", "2016-09-17", 900)).toEqual(["2009", "2010", "2011", "2012", "2013", "2014", "2015", "2016"]);
  });

  it("are months for a shorter one, with the year on January", () => {
    expect(labels("2010-07-20", "2011-02-01", 600)).toEqual(["Aug", "Sept", "Oct", "Nov", "Dec", "Jan 2011", "Feb"]);
  });

  it("carry the year on the first label when the stretch has no January", () => {
    expect(labels("2012-03-10", "2012-07-20", 500)).toEqual(["Apr 2012", "May", "Jun", "Jul"]);
  });

  it("carry the new year on its first label when January has no room", () => {
    expect(labels("2010-03-20", "2011-06-01", 200)).toEqual(["Apr", "Oct", "Apr 2011"]);
  });

  it("are days for a few weeks, with the month and one year", () => {
    expect(labels("2016-06-16", "2016-07-12", 480)).toEqual(["22 Jun 2016", "1 Jul", "8 Jul"]);
    expect(labels("2015-12-18", "2016-01-12", 480)).toEqual(["22 Dec", "1 Jan 2016", "8 Jan"]);
  });

  it("always name a year, and sit far enough apart to read", () => {
    const spans = [26, 60, 120, 200, 300, 450, 900, 3000];
    const widths = [240, 320, 480, 640, 1000];
    let checked = 0;
    for (const span of spans) {
      for (const width of widths) {
        for (const start of ["2009-12-20", "2012-02-10", "2014-06-16"]) {
          const all = ticks(start, 0, span, width);
          const at = all.map(([day]) => (day / span) * width);
          expect(all.length, `${start}, ${span} days, ${width}px`).toBeGreaterThan(0);
          expect(all.some(([, text]) => /\d{4}$/.test(text)), `${start}, ${span} days, ${width}px`).toBe(true);
          expect(at.slice(1).every((x, i) => x - at[i] >= 44), `${start}, ${span} days, ${width}px`).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBe(120);
  });
});
