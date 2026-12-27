import { describe, expect, it } from "vitest";
import { around, between, isWhole, LEAST, moved, pinched, pulled, withEnd, zoomed, type Days } from "./stretch";

const DAYS = 3000;
const inside = ([from, to]: Days) => from >= 0 && to <= DAYS - 1 && Number.isInteger(from) && Number.isInteger(to);

describe("a stretch of days", () => {
  it("is set around a day, and kept inside the record", () => {
    expect(around(1000, 182, DAYS)).toEqual([909, 1091]);
    expect(around(10, 182, DAYS)).toEqual([0, 182]);
    expect(around(2990, 182, DAYS)).toEqual([2817, 2999]);
    expect(around(40, 2800, DAYS)).toEqual([0, 2999]);
  });

  it("is all of the record where it comes within a tenth of its length", () => {
    expect([2699, 2700, 2999].map((length) => isWhole(length, DAYS))).toEqual([false, true, true]);
    for (const length of [2700, 2999, 4000]) expect(around(1500, length, DAYS), String(length)).toEqual([0, DAYS - 1]);
    const [from, to] = around(1500, 2699, DAYS);
    expect(to - from).toBe(2699);
    expect(inside([from, to])).toBe(true);
  });

  it("moves without growing or shrinking, and stops at the ends of the record", () => {
    expect(moved([100, 282], 30.4, DAYS)).toEqual([130, 312]);
    expect(moved([100, 282], -400, DAYS)).toEqual([0, 182]);
    expect(moved([2700, 2882], 400, DAYS)).toEqual([2817, 2999]);
  });

  it("can have each end pulled, but never past the other one", () => {
    expect(pulled([100, 282], "from", 60, DAYS)).toEqual([60, 282]);
    expect(pulled([100, 282], "from", 400, DAYS)).toEqual([282 - LEAST, 282]);
    expect(pulled([100, 282], "to", 40, DAYS)).toEqual([100, 100 + LEAST]);
    expect(pulled([100, 282], "to", 5000, DAYS)).toEqual([100, 2999]);
  });

  it("runs between the two days that a visitor drags over, whichever comes first", () => {
    expect([between(100, 300, DAYS), between(300, 100, DAYS)]).toEqual([[100, 300], [100, 300]]);
    expect(between(-50, 4000, DAYS)).toEqual([0, 2999]);
    // A press that hardly moves gives the shortest stretch around it.
    for (const day of [0, 3, 1500, 2996, 2999]) {
      const [from, to] = between(day, day + 1, DAYS);
      expect([to - from, from <= day && to >= day, inside([from, to])], String(day)).toEqual([LEAST, true, true]);
    }
  });

  it("can have each end set to a day that is named, and goes along where that day lies beyond the other end", () => {
    expect(withEnd([100, 282], "from", 60, DAYS)).toEqual([60, 282]);
    expect(withEnd([100, 282], "to", 500, DAYS)).toEqual([100, 500]);
    expect(withEnd([100, 282], "from", 500, DAYS)).toEqual([500, 682]);
    expect(withEnd([1000, 1182], "to", 500, DAYS)).toEqual([318, 500]);
    for (const [end, day] of [["from", 0], ["from", 277], ["from", 2999], ["from", 9000], ["to", 0], ["to", 103], ["to", 2999], ["to", -9]] as const) {
      const [from, to] = withEnd([100, 282], end, day, DAYS);
      expect([to - from >= LEAST, inside([from, to])], `${end} ${day}`).toEqual([true, true]);
      // The day that was asked for is the first or the last one, as far as the record allows.
      const asked = Math.min(DAYS - 1, Math.max(0, day));
      expect(end === "from" ? Math.min(asked, DAYS - 1 - LEAST) === from : Math.max(asked, LEAST) === to, `${end} ${day}`).toBe(true);
    }
  });

  it("grows and shrinks around the day under the pointer", () => {
    expect(zoomed([100, 300], 200, 0.5, DAYS)).toEqual([150, 250]);
    expect(zoomed([100, 300], 100, 0.5, DAYS)).toEqual([100, 200]);
    expect(zoomed([100, 300], 300, 0.5, DAYS)).toEqual([200, 300]);
    expect(zoomed([100, 300], 200, 0.001, DAYS)).toHaveLength(2);
    let checked = 0;
    for (const by of [0.001, 0.5, 0.97, 1, 1.04, 2, 50]) {
      for (const day of [100, 133, 200, 300]) {
        const next = zoomed([100, 300], day, by, DAYS);
        expect(inside(next) && next[1] - next[0] >= LEAST, `${day} by ${by}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBe(28);
  });

  it("keeps two days under the two fingers that took hold of them", () => {
    let checked = 0;
    for (const [one, other] of [[1000, 1100], [1100, 1000]]) {
      for (const at of [[0.2, 0.8], [0.45, 0.55], [0.1, 0.4], [0.7, 0.95]] as [number, number][]) {
        const shares: [number, number] = one < other ? at : [at[1], at[0]];
        const [from, to] = pinched([one, other], shares, DAYS);
        const place = (day: number) => (day - from) / (to - from);
        expect(Math.abs(place(one) - shares[0]), `${one}, ${other} at ${at}`).toBeLessThan(0.02);
        expect(Math.abs(place(other) - shares[1]), `${one}, ${other} at ${at}`).toBeLessThan(0.02);
        checked++;
      }
    }
    expect(checked).toBe(8);
    // Fingers side by side ask for more days than there are.
    expect(pinched([1000, 1100], [0.5, 0.5], DAYS)).toEqual([0, 2999]);
    expect(inside(pinched([5, 2990], [0.1, 0.9], DAYS))).toBe(true);
  });
});
