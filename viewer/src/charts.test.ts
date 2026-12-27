import { describe, expect, it } from "vitest";
import { alarmShown, cuts, least, stack, type Shown } from "./charts";
import { FOLLOWS } from "./alarms";
import { MOST } from "./readings";
import { wells } from "./testdata";

describe("the charts of a well", () => {
  it("fill the height they are given, one under the other, with room for a name over each small one", () => {
    let checked = 0;
    for (let more = 0; more <= 700; more += 20) {
      for (let small = 0; small <= MOST; small++) {
        const height = least(small) + more;
        const { boxes, foot } = stack(height, small);
        const where = `${small} under the large one in ${height}`;
        expect(boxes, where).toHaveLength(small + 1);
        expect(height - foot, where).toBe(30);
        const last = boxes[boxes.length - 1];
        expect(last.top + last.height, where).toBe(foot);
        boxes.slice(1).forEach((box, i) => {
          const above = box.top - (boxes[i].top + boxes[i].height);
          expect(above >= 30 && above <= 40, where).toBe(true);
          expect(box.height, where).toBe(boxes[1].height);
        });
        checked++;
      }
    }
    expect(checked).toBe(180);
  });

  it("can be read at the least height that they are given", () => {
    for (let small = 0; small <= MOST; small++) {
      const [large, one] = stack(least(small), small).boxes;
      expect(large.height, String(small)).toBeGreaterThanOrEqual(90);
      if (one) expect(one.height, String(small)).toBeGreaterThanOrEqual(36);
      if (one) expect(large.height, String(small)).toBeGreaterThan(2 * one.height);
    }
    // The charts of a laptop's screen, 1440 by 789 pixels, have about 400 pixels, which is enough for all of them.
    expect(least(MOST)).toBeLessThanOrEqual(400);
  });

  it("have the values of an axis far enough apart to read", () => {
    let checked = 0;
    for (let height = 36; height < 500; height += 7) {
      for (const most of [2, 4]) {
        const steps = cuts(height, most);
        expect(steps >= 1 && steps <= most, String(height)).toBe(true);
        if (steps > 1) expect((height - 12) / steps, String(height)).toBeGreaterThanOrEqual(26);
        checked++;
      }
    }
    expect(checked).toBe(134);
    expect([cuts(40, 2), cuts(90, 2), cuts(400, 4)]).toEqual([1, 2, 4]);
  });

  it("show an open alarm only on the reading that it was raised on", () => {
    const [alarm] = wells.flatMap((w) => w.alarms);
    const on = (channel: string) => alarmShown({ alarm, channel } as Shown);
    expect([on(FOLLOWS[alarm.check]), on("oil"), alarmShown({ alarm: null, channel: "index" } as Shown)]).toEqual([alarm, null, null]);
  });
});
