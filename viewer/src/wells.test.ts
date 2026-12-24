import { describe, expect, it } from "vitest";
import { has } from "./model";
import { field, wells } from "./testdata";
import { OPENS } from "./wells";

describe("the page of a well", () => {
  it("opens on a reading that the well has", () => {
    expect(wells).toHaveLength(7);
    expect(Object.keys(OPENS)).toEqual(wells.map((w) => w.name));
    expect(wells.filter((w) => !has(field, w, OPENS[w.name]))).toEqual([]);
  });
});
