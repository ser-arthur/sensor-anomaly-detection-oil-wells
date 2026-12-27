import { describe, expect, it } from "vitest";
import { placed } from "./picture";

describe("the picture of the charts that a visitor can save", () => {
  it("has room for the large chart, for each small one with its name over it, and for the dates", () => {
    for (const small of [0, 1, 2, 3, 4]) {
      const { boxes, high } = placed(small);
      expect(boxes).toHaveLength(small + 1);
      // A name stands 14 pixels over its chart, in letters of 15.
      boxes.slice(1).forEach((box, i) => expect(box.top - (boxes[i].top + boxes[i].height), String(small)).toBeGreaterThanOrEqual(14 + 15));
      const last = boxes[boxes.length - 1];
      expect(high - (last.top + last.height), String(small)).toBeGreaterThan(40);
      expect(boxes[0].height, String(small)).toBeGreaterThan(3 * (boxes[1]?.height ?? 0));
    }
  });
});
