import { describe, expect, it } from "vitest";
import { centred, daysIn, middleOf } from "./days";

describe("the table of days", () => {
  it("has an odd number of days, as many as fit beside the names", () => {
    expect([358, 520, 800, 1100, 2400].map(daysIn)).toEqual([3, 3, 7, 11, 15]);
    for (let width = 200; width < 2600; width += 13) {
      const [days, wide] = [daysIn(width), width >= 520];
      expect(days % 2, String(width)).toBe(1);
      expect(days >= 3 && days <= 15, String(width)).toBe(true);
      if (days > 3) expect((wide ? 176 : 124) + days * (wide ? 84 : 72), String(width)).toBeLessThanOrEqual(width);
    }
  });

  it("has a picked day in its middle, or as near to it as the record allows", () => {
    expect(centred(100, 7, 3000)).toEqual([97, 103]);
    expect(centred(1, 7, 3000)).toEqual([0, 6]);
    expect(centred(2999, 7, 3000)).toEqual([2993, 2999]);
    expect(centred(2, 7, 5)).toEqual([0, 4]);
  });

  it("stays where it is while the picked day is in it, and follows one that isn't", () => {
    const on = { lo: 50, hi: 400, days: 3000 };
    expect(middleOf({ ...on, day: 100 }, 7, { at: null, day: null })).toBe(100);
    expect(middleOf({ ...on, day: 102 }, 7, { at: 100, day: 100 })).toBe(100);
    expect(middleOf({ ...on, day: 200 }, 7, { at: 100, day: 100 })).toBe(200);
    // The arrows moved it away from the picked day, which hasn't changed.
    expect(middleOf({ ...on, day: 100 }, 7, { at: 121, day: 100 })).toBe(121);
  });

  it("opens in the middle of the charts, and goes along when they move away from it", () => {
    expect(middleOf({ day: null, lo: 50, hi: 150, days: 3000 }, 7, { at: null, day: null })).toBe(100);
    expect(middleOf({ day: null, lo: 500, hi: 700, days: 3000 }, 7, { at: 100, day: null })).toBe(600);
    expect(middleOf({ day: 640, lo: 500, hi: 700, days: 3000 }, 7, { at: 100, day: 640 })).toBe(640);
  });
});
