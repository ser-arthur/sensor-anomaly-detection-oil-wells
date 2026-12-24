import { describe, expect, it } from "vitest";
import { exploreHash, parseHash, reasonsAt, stopped } from "./model";
import { GROUPS } from "./rules";
import { dayIn, field, well } from "./testdata";

const rules = GROUPS.flatMap((g) => g.rules.map((r) => ({ ...r, blue: !!g.blue })));
const shapes = rules.flatMap((r) => (r.shape ? [{ ...r, shape: r.shape }] : []));

describe("the Rules page", () => {
  it("has every rule once, and names a part of a rule that lets a real change through", () => {
    const codes = rules.filter((r) => r.code && !r.name).map((r) => r.code);
    expect(codes).toHaveLength(17);
    expect([...codes].sort()).toEqual(Object.keys(field.rules).sort());
    expect(rules.filter((r) => r.name).map((r) => [r.code, r.name])).toEqual([["", "Well shut in"], ["R6", "Seawater pumped in"]]);
  });

  it("shows a stretch of the record for every rule that found something", () => {
    expect(shapes).toHaveLength(18);
    expect(rules.filter((r) => !r.shape).map((r) => r.code)).toEqual(["R13"]);
    expect(field.rule_counts.R13).toBeUndefined();
    expect(shapes.filter((r) => r.code && !Object.keys(field.rule_counts[r.code] ?? {}).length)).toEqual([]);
  });

  it("opens each stretch on a day that the rule gives a reason for", () => {
    let checked = 0;
    for (const { code, name, shape } of shapes) {
      const w = well(shape.well);
      const [from, open, to] = [shape.from, shape.open, shape.to].map((iso) => dayIn(w, iso));
      const where = `${name ?? code} on ${shape.well}`;
      expect(from < open && open < to, where).toBe(true);
      expect(to - from, where).toBeGreaterThan(14);
      expect(to - from, where).toBeLessThan(200);
      expect([shape.channel, ...(shape.beside ? [shape.beside] : [])].filter((c) => !w.channels[c]), where).toEqual([]);
      if (code) expect(reasonsAt(field, w, shape.channel, open, code[0] === "E").map((c) => field.reasons[c].rule), where).toContain(code);
      else expect(stopped(field, w, open), where).toBe("all");
      expect(parseHash(exploreHash(shape.well, shape.channel, shape.open)).date, where).toBe(shape.open);
      checked++;
    }
    expect(checked).toBe(18);
  });

  it("draws two readings on one axis only where it holds them both", () => {
    const shared = shapes.filter((r) => r.shape.axis);
    expect(shared).toHaveLength(1);
    for (const { shape } of shared) {
      const w = well(shape.well);
      const days = [dayIn(w, shape.from), dayIn(w, shape.to) + 1];
      const values = [shape.channel, shape.beside!].flatMap((c) => w.channels[c].v.slice(...days)).filter((v): v is number => !!v);
      const [low, high] = shape.axis!;
      expect(values.length).toBeGreaterThan(40);
      expect(values.filter((v) => v > high)).toEqual([]);
      expect(low).toBeLessThan(high);
    }
  });
});
