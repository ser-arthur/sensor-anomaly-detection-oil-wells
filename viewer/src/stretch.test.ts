import { describe, expect, it } from "vitest";
import { around, between, isWhole, LEAST, marked, moved, pinched, pulled, typed, zoomed, type Days, type Period } from "./stretch";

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

  it("can be as short as two days where these are asked for by their dates", () => {
    expect(between(100, 101, DAYS, 1)).toEqual([100, 101]);
    expect(between(102, 100, DAYS, 1)).toEqual([100, 102]);
    // One day alone, or two that lie outside the record, give two days too.
    for (const [one, other] of [[100, 100], [0, 0], [2999, 2999], [5000, 6000], [-9, -3]]) {
      const [from, to] = between(one, other, DAYS, 1);
      expect([to - from, inside([from, to])], `${one}, ${other}`).toEqual([1, true]);
    }
  });

  it("doesn't grow when a visitor zooms into one that is shorter than zooming leads to", () => {
    for (const days of [[100, 101], [0, 2], [2997, 2999]] as Days[]) {
      expect(zoomed(days, days[0], 0.5, DAYS), String(days)).toEqual(days);
      const [from, to] = zoomed(days, days[0], 2, DAYS);
      expect([to - from, inside([from, to])], String(days)).toEqual([2 * (days[1] - days[0]), true]);
      const [first, last] = pinched(days, [0.05, 0.95], DAYS, days[1] - days[0]);
      expect([last - first < LEAST, inside([first, last])], String(days)).toEqual([true, true]);
      // Each end can still be pulled away from the other one, and back to where it was.
      expect([pulled(days, "from", -50, DAYS), pulled(days, "to", 5000, DAYS)], String(days)).toEqual([[0, days[1]], [days[0], 2999]]);
      expect([pulled(days, "from", 5000, DAYS), pulled(days, "to", -50, DAYS)], String(days)).toEqual([days, days]);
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

describe("a period that is being chosen", () => {
  it("has its first day after one press, and its last day after the next", () => {
    const first = marked([100, 282], "from", 150);
    expect(first).toEqual([150, null]);
    expect(marked(first, "to", 200)).toEqual([150, 200]);
    // Two days are the shortest one.
    expect(marked(first, "to", 151)).toEqual([150, 151]);
  });

  it("starts again with a day that isn't after its first one", () => {
    expect(marked([150, null], "to", 149)).toEqual([149, null]);
    expect(marked([150, null], "to", 150)).toEqual([150, null]);
    // The same goes for one that has both days, where only its last one was to change.
    expect(marked([150, 282], "to", 100)).toEqual([100, null]);
    expect(marked([150, 282], "to", 200)).toEqual([150, 200]);
  });

  it("keeps the date that wasn't typed, unless it can't be the last one any more", () => {
    expect(typed([100, 282], "from", 150)).toEqual([150, 282]);
    expect(typed([100, 282], "to", 200)).toEqual([100, 200]);
    expect(typed([100, null], "from", 150)).toEqual([150, null]);
    for (const day of [282, 283, 900]) expect(typed([100, 282], "from", day), String(day)).toEqual([day, null]);
  });

  it("never has a last day that comes before its first", () => {
    let checked = 0;
    for (const period of [[100, 282], [100, null], [0, 2999]] as Period[]) {
      for (const end of ["from", "to"] as const) {
        for (let day = 0; day < DAYS; day += 7) {
          const [from, to] = marked(period, end, day);
          expect(from === day || to === day, `${period} ${end} ${day}`).toBe(true);
          expect(to == null || to > from, `${period} ${end} ${day}`).toBe(true);
          const [first, last] = typed(period, "from", day);
          expect(last == null || last > first, `${period} ${day}`).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBe(2574);
  });
});
