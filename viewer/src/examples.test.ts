import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { alarmOn, BEHIND, eventOf, KEY, SPAN } from "./alarms";
import { EXAMPLES, inRows, saysOf } from "./examples";
import { alarmHash, formatDate, isoOf, parseHash, valueAt } from "./model";
import { dayIn, field, well } from "./testdata";
import type { Alarm } from "./types";

/** Whether something besides the readings points to the change. */
const backed = ({ behind }: Pick<Alarm, "behind">) => behind !== "nothing";
const boxes = page.split('<article class="example">').slice(1);
const examples = field.changes.map((of, i) => ({ of, id: EXAMPLES[i], box: boxes[i], a: of.alarms[0], channel: Object.keys(of.channels)[0] }));

describe("the two changes on the first page", () => {
  it("are stretches of the record, each with its alarm and the crew's job behind it", () => {
    expect(examples.map(({ of, channel, a }) => [of.name, channel, isoOf(of.start, a.raised), a.behind, of.jobs.length])).toEqual([
      ["F-15 D", "index", "2015-08-19", "job", 1],
      ["F-14", "water_cut", "2009-06-23", "marked", 0],
    ]);
    for (const { of, a, channel } of examples) {
      const w = well(of.name);
      const from = dayIn(w, of.start);
      expect(of.channels[channel].v).toEqual(w.channels[channel].v.slice(from, from + of.days));
      const own = alarmOn(w, isoOf(of.start, a.raised))!;
      expect([a.level, a.low, a.high, a.compared.flat().map((day) => day + from)]).toEqual([own.level, own.low, own.high, own.compared.flat()]);
      const [here, there] = [eventOf(of, a)!, eventOf(w, own)!];
      expect([here.says, here.from + from, here.to + from]).toEqual([there.says, there.from, there.to]);
      expect(here.from).toBeGreaterThan(0);
    }
  });

  it("stand in boxes that name the well, the days and the alarm, and that lead to it", () => {
    expect(boxes).toHaveLength(2);
    for (const { of, id, box, a } of examples) {
      const day = (d: number, how = {}) => formatDate(of.start, d, how);
      const [first, last, raised] = [day(0), day(of.days - 1), day(a.raised)];
      const sameYear = first.slice(-4) === last.slice(-4);
      expect(box).toContain(`id="${id}"`);
      expect(box).toContain(`href="${alarmHash(of.name, isoOf(of.start, a.raised))}"`);
      expect(box).toContain(`${of.name}, ${day(a.raised, { day: undefined })}</a>`);
      expect(box).toContain(`of well ${of.name}, ${sameYear ? first.slice(0, -5) : first} to ${last}, with the alarm of ${sameYear ? raised.slice(0, -5) : raised}"`);
      expect(box).toContain(`The bold line is the median of ${SPAN[a.check]} days.`);
      expect(backed(a)).toBe(true);
    }
  });

  it("have readings before the change and after the alarm", () => {
    for (const { of, a, channel } of examples) {
      const has = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => valueAt(of, channel, from + i)).filter((v) => v != null).length;
      expect(has(0, a.begins), of.name).toBeGreaterThan(40);
      expect(has(a.raised, of.days), of.name).toBeGreaterThan(40);
    }
  });
});

describe("the circles on the first page", () => {
  const rows = inRows(field.alarms);

  it("are every alarm once, in a row for each check, with the strongest evidence first", () => {
    expect(field.alarms).toHaveLength(28);
    expect(rows.map((row) => [row.length, row.filter(backed).length])).toEqual([[19, 7], [9, 4]]);
    for (const row of rows) expect(row.map((a) => BEHIND.indexOf(a.behind))).toEqual([...row.map((a) => BEHIND.indexOf(a.behind))].sort());
    expect(BEHIND.map((behind) => rows.map((row) => row.filter((a) => a.behind === behind).length))).toEqual([[5, 1], [2, 3], [12, 5]]);
    expect(new Set(rows.flat()).size).toBe(28);
  });

  it("have a key that names each kind of circle", () => {
    const key = page.slice(page.indexOf('id="circles"')).match(/<ul class="key">([\s\S]*?)<\/ul>/)?.[1] ?? "";
    expect([...key.matchAll(/<span class="ring (\w+)"><\/span>([^<]+)</g)].map(([, behind, says]) => [behind, says])).toEqual(Object.entries(KEY));
  });

  it("say what they are and lead to a real alarm", () => {
    for (const a of rows.flat()) {
      const { well: name, date } = parseHash(alarmHash(a.well, a.date));
      const found = alarmOn(well(name!), date!)!;
      expect([found.check, found.change, found.behind]).toEqual([a.check, a.change, a.behind]);
      const [on, what] = saysOf(a);
      expect(on).toBe(`${a.well}, ${formatDate(a.date, 0)}`);
      expect(what.toLowerCase().endsWith(", " + KEY[a.behind].toLowerCase())).toBe(true);
    }
    expect(saysOf(rows[0][0])).toEqual(["F-14, 3 February 2012", "Sudden fall in productivity, explained by the crew's work"]);
  });
});
