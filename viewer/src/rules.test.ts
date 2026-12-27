import { describe, expect, it } from "vitest";
import { alarmOn, CHECKS, FOLLOWS } from "./alarms";
import { exploreHash, isoOf, parseHash, reasonsAt, stopped } from "./model";
import { GROUPS, idOf, ruleOf } from "./rulebook";
import { dayIn, field, well } from "./testdata";

const rules = GROUPS.flatMap((g) => g.rules.map((r) => ({ ...r, blue: !!g.blue })));
const shapes = rules.flatMap((r) => (r.shape ? [{ ...r, shape: r.shape }] : []));

describe("the Rules page", () => {
  it("has every rule once, and names a part of a rule that lets a real change through and the checks for changes", () => {
    const codes = rules.filter((r) => r.code && !r.name).map((r) => r.code);
    expect(codes).toHaveLength(17);
    // The check for sudden changes sets a label too, on the days that it can't judge, so the file has its name among the rules.
    const { sudden, ...own } = field.rules;
    expect([...codes].sort()).toEqual(Object.keys(own).sort());
    expect(rules.filter((r) => r.name).map((r) => [r.code, r.name])).toEqual([["", "Well closed"], ["R6", "Seawater pumped in"], ["", sudden], ["", "Rises in water"]]);
    // A link such as #rules/sudden opens the page at that check.
    expect(rules.filter((r) => r.check).map((r) => [r.check, r.id])).toEqual(CHECKS.map((check) => [check, check]));
  });

  it("can be named and explained from its address, wherever a reading or an alarm rests on it", () => {
    const named = [...new Set(Object.values(field.reasons).map((r) => r.rule)), "seawater", ...CHECKS];
    expect(named.length).toBeGreaterThan(18);
    for (const id of named) expect([/^[A-Z][a-z]/.test(ruleOf(field, id).name), /^[A-Z].*\.$/.test(ruleOf(field, id).says)], id).toEqual([true, true]);
    expect([ruleOf(field, "R3").name, ruleOf(field, "seawater").name, ruleOf(field, "water").name]).toEqual([field.rules.R3, "Seawater pumped in", "Rises in water"]);
    const own = rules.map(idOf).filter(Boolean);
    expect(new Set(own).size).toBe(own.length);
  });

  it("shows a stretch of the record for every rule that found something", () => {
    expect(shapes).toHaveLength(20);
    expect(rules.filter((r) => !r.shape).map((r) => r.code)).toEqual(["R13"]);
    expect(field.rule_counts.R13).toBeUndefined();
    expect(shapes.filter((r) => r.code && !Object.keys(field.rule_counts[r.code] ?? {}).length)).toEqual([]);
  });

  it("opens each stretch on a day that the rule gives a reason for, or on an alarm", () => {
    let checked = 0;
    for (const { code, name, check, shape } of shapes) {
      const w = well(shape.well);
      const [from, open, to] = [shape.from, shape.open, shape.to].map((iso) => dayIn(w, iso));
      const where = `${name ?? code} on ${shape.well}`;
      expect(from < open && open < to, where).toBe(true);
      expect(to - from, where).toBeGreaterThan(14);
      expect(to - from, where).toBeLessThan(check === "water" ? 430 : 200);
      expect([shape.channel, ...(shape.beside ? [shape.beside] : [])].filter((c) => !w.channels[c]), where).toEqual([]);
      if (code) expect(reasonsAt(field, w, shape.channel, open, code[0] === "E").map((c) => field.reasons[c].rule), where).toContain(code);
      else if (check) expect([alarmOn(w, shape.open)?.check, shape.channel], where).toEqual([check, FOLLOWS[check]]);
      else expect(stopped(field, w, open), where).toBe("all");
      expect(parseHash(exploreHash(shape.well, shape.channel, shape.open)).date, where).toBe(shape.open);
      checked++;
    }
    expect(checked).toBe(20);
  });

  it("shows each check for changes on the stretch that the first page has for it", () => {
    const own = shapes.filter((r) => r.check).map(({ shape }) => [shape.well, shape.from, dayIn(well(shape.well), shape.to) - dayIn(well(shape.well), shape.from) + 1, shape.open]);
    expect(own).toEqual(field.changes.map((c) => [c.name, c.start, c.days, isoOf(c.start, c.alarms[0].raised)]));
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
