import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { heightOf } from "./drops";
import { alarmOn, SIGNS } from "./alarms";
import { exampleHeight } from "./examples";
import { SIGN } from "./findings";
import { alarmHash, exploreHash, parseHash, REPO, trustAt } from "./model";
import { mapHeight } from "./overview";
import { ICON } from "./readings";
import { GROUPS } from "./rulebook";
import css from "./style.css?raw";
import { dayIn, field, well } from "./testdata";

const code = import.meta.glob<string>(["./*.ts", "!./*.test.ts"], { eager: true, query: "?raw", import: "default" });
const source = Object.values(code).join("\n");
const all = (text: string, found: RegExp) => [...text.matchAll(found)].map((m) => m[1]);
/** The rules of the style sheet for a wide screen, which come before all but a few of those for other ones. */
const wide = css.slice(0, css.indexOf("/* ---------- smaller screens"));
/** The rules for another kind of screen. */
const media = (query: string) => {
  const at = css.indexOf(`@media ${query} {`);
  if (at < 0) throw new Error(`style.css has nothing for ${query}`);
  return css.slice(at, css.indexOf("\n}", at));
};

describe("the page's menu", () => {
  const menu = page.match(/<nav class="nav"[\s\S]*?<\/nav>/)?.[0] ?? "";

  it("leads to four pages, each shown only when it is the one named", () => {
    const pages = all(menu, /data-view="(\w+)"/g);
    expect(pages).toEqual(["overview", "explore", "rules", "evidence"]);
    expect(all(menu, /href="#(\w+)"/g)).toEqual(pages);
    expect(all(page, /<main class="view[^"]*" id="view-(\w+)"/g)).toEqual(pages);
    expect(css).toContain(".view { display: none;");
    for (const name of pages) expect(css).toContain(`[data-page="${name}"] #view-${name}`);
  });

  it("opens on the page that a link names, before the app has loaded", () => {
    const head = all(page.slice(0, page.indexOf("</head>")), /<script>([\s\S]*?)<\/script>/g);
    expect(head).toHaveLength(1);
    const opensOn = (hash: string) => {
      const documentElement = { dataset: {} as Record<string, string> };
      new Function("location", "localStorage", "document", head[0])({ hash }, { getItem: () => null }, { documentElement });
      return documentElement.dataset.page;
    };
    const links = ["", "#", "#overview", "#explore", "#explore/F-12", "#explore/F-15%20D/dht/2016-07-10", "#explore/F-15%20D/alarm/2015-08-19", "#rules", "#rules/R3", "#rules/sudden", "#evidence", "#evidence/crew", "#nowhere", "#rulesets", "#explorer/F-12"];
    expect(links).toHaveLength(15);
    expect(links.map(opensOn)).toEqual(links.map((hash) => parseHash(hash).view));
  });
});

describe("the page's icons", () => {
  const drawn = all(page, /<symbol id="i-([\w-]+)"/g);
  const [readings, causes, groups, tests] = [Object.values(ICON), Object.values(SIGN), GROUPS.map((g) => g.icon), all(code["./evidence.ts"], /\bicon: "([\w-]+)"/g)];
  const verdicts = Object.values(SIGNS);

  it("are each drawn once, and each used", () => {
    expect(drawn).toHaveLength(55);
    expect(new Set(drawn).size).toBe(drawn.length);
    // A call can choose between two icons, so every word in it that names one counts.
    const called = [...source.matchAll(/\bicon\((.*)/g)].flatMap(([, rest]) => all(rest, /"([\w-]+)"/g)).filter((name) => drawn.includes(name));
    const used = new Set([...all(page, /href="#i-([\w-]+)"/g), ...called, ...readings, ...causes, ...groups, ...tests, ...verdicts]);
    expect([...drawn].filter((name) => !used.has(name))).toEqual([]);
  });

  it("stand for every reading, every kind of finding, every group of rules and every test", () => {
    expect([readings.length, causes.length, groups.length, tests.length, verdicts.length]).toEqual([17, 17, 6, 5, 3]);
    expect(Object.keys(ICON).sort()).toEqual(Object.keys(field.channels).sort());
    const named = [...readings, ...causes, ...groups, ...tests, ...verdicts, ...all(page, /href="#i-([\w-]+)"/g), ...all(source, /\bicon\("([\w-]+)"/g)];
    expect(named.filter((name) => !drawn.includes(name))).toEqual([]);
  });
});

describe("the page's lists, dates and explanations", () => {
  /** What a browser draws in its own way, in the page or as the app would make it. */
  const own: [what: string, found: RegExp, example: string][] = [
    ["a list of choices", /<select\b|<datalist\b|"(?:select|datalist)"/, 'el("select")'],
    ["a picker", /\btype(?: = |=)"(?:date|time|month|week|datetime-local|color|number|range|file)"/, 'field.type = "date"'],
    ["an explanation", /\btitle="|(?<!document)\.title = |"title"/, "open.title = says"],
    ["a question", /\b(?:alert|confirm|prompt)\(/, 'confirm("Sure?")'],
  ];

  it("are the app's own, and none is left to the browser", () => {
    expect(own.filter(([, found, example]) => !found.test(example))).toEqual([]);
    const files = { "index.html": page, ...code };
    expect(Object.keys(files).length).toBeGreaterThan(35);
    expect(Object.values(files).filter((text) => text.length < 100)).toEqual([]);
    const left = Object.entries(files).flatMap(([name, text]) => own.filter(([, found]) => found.test(text)).map(([what]) => `${name}: ${what}`));
    expect(left).toEqual([]);
  });

  it("show a press in the app's own way, and not as a flash in the browser's colour", () => {
    expect(css).toMatch(/\nhtml \{[^}]*-webkit-tap-highlight-color: transparent;/);
    expect(css).toMatch(/\n@media \(hover: none\) \{ :is\(a, button, summary\):active \{/);
  });

  it("open from buttons that say so", () => {
    for (const id of ["which", "to-date"]) expect(page.match(new RegExp(`<button [^>]*id="${id}"[^>]*>`))?.[0], id).toMatch(/aria-haspopup="dialog" aria-expanded="false"/);
    expect(code["./charts.ts"]).toContain('name.setAttribute("aria-haspopup", "dialog");');
    expect(page).toMatch(/<dialog class="calendar" id="calendar" aria-label="[^"]+"><\/dialog>\s*<\/body>/);
  });
});

describe("the buttons for how much of a record to show", () => {
  it("show as many days as they say", () => {
    const buttons = [...page.matchAll(/data-r="(\w+)">([^<]+)</g)].map(([, days, says]) => [says, days]);
    const days = (n: number, unit: number) => String(Math.floor(n * unit));
    expect(buttons).toEqual([["All years", "all"], ["2 years", days(2, 365)], ["6 months", days(6, 365 / 12)], ["1 month", days(1, 365 / 12)]]);
  });

  it("have two more over the charts of a narrow screen, to the days before and after", () => {
    const period = page.slice(page.indexOf('id="period"'), page.indexOf('id="scroll"'));
    expect([...period.matchAll(/<button [^>]*id="(\w+)" aria-label="([^"]+)"/g)].map(([, id, says]) => [id, says])).toEqual([["earlier", "Earlier days"], ["later", "Later days"]]);
    expect(css).toMatch(/\n\.period \{ display: none; \}/);
  });
});

describe("the first page", () => {
  it("opens on the health map, with the two drops and the alarms for changes after it", () => {
    const home = page.slice(page.indexOf('id="view-overview"'), page.indexOf('id="view-explore"'));
    expect(all(home, / id="(field-map|drop-\w+|example-\w+|circles)"/g)).toEqual(["field-map", "drop-gauge", "drop-seawater", "example-sudden", "example-water", "circles"]);
  });
});

describe("the links on the first page", () => {
  const links = all(page, /href="(#explore\/[^"]+)"/g);
  const alarms = links.filter((hash) => parseHash(hash).alarm);

  it("lead to readings that show what they say", () => {
    const readings = links.filter((hash) => !alarms.includes(hash));
    expect(readings).toHaveLength(6);
    const labels = readings.map((hash) => {
      const { well: name, channel, date } = parseHash(hash);
      expect(exploreHash(name!, channel!, date!)).toBe(hash);
      return trustAt(field, well(name!), channel!, dayIn(well(name!), date!), false);
    });
    expect(labels).toEqual(["failed", "failed", "suspect", "suspect", "failed", "valid"]);
  });

  it("lead to alarms that were raised", () => {
    expect(alarms).toHaveLength(2);
    for (const hash of alarms) {
      const { well: name, date } = parseHash(hash);
      expect(alarmHash(name!, date!)).toBe(hash);
      expect(alarmOn(well(name!), date!), hash).toBeDefined();
    }
  });

  it("lead to each of the four tests of the labels, to those of the alarms, and to the code", () => {
    const tests = all(page, /href="#evidence\/(\w+)"/g);
    expect(tests).toEqual(["planted", "review", "crew", "engineer", "changes"]);
    expect(all(code["./evidence.ts"], /\bid: "(\w+)"/g)).toEqual(tests);
    expect(code["./evidence.ts"]).toContain("Four tests compare their results with answers from other sources, and a fifth covers the alarms");
    expect(page).toContain(`href="${REPO}"`);
  });
});

describe("the room kept for the drawings before they are drawn", () => {
  it("is the height that each is drawn at", () => {
    const room = (rules: string, name: string) => Number(rules.match(new RegExp(`\\n *\\.${name} \\{[^}]*min-height: (\\d+)px`))?.[1]);
    const [tablet, phone] = [media("(max-width: 1100px)"), media("(max-width: 760px)")];
    expect([wide, phone].map((rules) => room(rules, "drop-chart"))).toEqual([heightOf(false), heightOf(true)]);
    expect([wide, phone].map((rules) => room(rules, "example-chart"))).toEqual([exampleHeight(false), exampleHeight(true)]);
    const wells = field.wells.length;
    expect([wide, tablet, phone].map((rules) => room(rules, "field-map"))).toEqual([mapHeight(wells, false, false), mapHeight(wells, false, true), mapHeight(wells, true, true)]);
  });

  it("is no wider than its column, so an empty drawing never widens a phone's page", () => {
    expect(css).toMatch(/\ncanvas \{[^}]*max-width: 100%;/);
  });
});

describe("the page's type", () => {
  it("is never smaller than 12 pixels, in the page or on a chart", () => {
    const sizes = [...all(css, /font-size: (\d+(?:\.\d+)?)px/g), ...all(css, /font: [^;]*?(\d+)px/g), ...all(css, /clamp\((\d+)px/g)].map(Number);
    const drawn = all(source, /`(?:\d+ )?(\d+)px \$\{FONT\}`/g).map(Number);
    expect(sizes.length).toBeGreaterThan(60);
    expect(drawn.length).toBeGreaterThan(5);
    expect([...sizes, ...drawn].filter((px) => px < 12)).toEqual([]);
  });
});

describe("the Wells page on a wide screen", () => {
  it("gives the width of a pane that is folded away to the charts, at every size of the window", () => {
    // Later rules make the panes narrower on a smaller screen, and would win over a folded one that has no more to name it.
    const widths = [...css.matchAll(/(?<=[{}]\s*)([^{}@]+?) \{([^{}]*--(?:left|right): \d+px[^{}]*)\}/g)].map(([, rule, sets]) => [rule.trim().replace(/^\/\*[\s\S]*\*\/\s*/, ""), ...all(sets, /--(?:left|right): (\d+)px/g).map(Number)] as const);
    const [open, away] = [widths.filter(([rule]) => rule === ".desk"), widths.filter(([rule]) => /^\.desk\.no-(readings|side)$/.test(rule))];
    expect([open.length, away.length, widths.length]).toEqual([3, 4, 7]);
    expect(open.map(([, ...both]) => both)).toEqual([[324, 384], [304, 348], [252, 328]]);
    expect(away.filter(([, width]) => Number(width) > 54)).toEqual([]);
  });

  it("has a place for everything that the app fills in", () => {
    const ids = new Set(all(page, / id="([\w-]+)"/g));
    const asked = new Set([...all(source, /\$(?:<\w+>)?\("([\w-]+)"\)/g), "about", "proof", "crumb"]);
    expect(asked.size).toBeGreaterThan(25);
    expect([...asked].filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe("a narrow screen", () => {
  const [tablet, phone] = [media("(max-width: 1100px)"), media("(max-width: 760px)")];

  it("starts at the same width in the code and in the style sheet", () => {
    expect(all(code["./dom.ts"], /matchMedia\("\(max-width: (\d+)px\)"\)/g)).toEqual(["1100"]);
    expect(all(code["./dom.ts"], /innerWidth <= (\d+)/g)).toEqual(["760"]);
    expect(css).toContain("@media (min-width: 1101px)");
    expect(css).toContain("@media screen and (min-width: 1101px)");
  });

  it("has one part of a well's page on it at a time: a list, or the page of an entry", () => {
    expect(page).toMatch(/<button type="button" data-tab="found">Findings<\/button>\s*<button type="button" data-tab="readings">Readings<\/button>/);
    expect(tablet).toContain('[data-screen="found"] :is(.readings, .charts), [data-screen="readings"] :is(.side, .charts), [data-screen="entry"] :is(.well-bar, .lists, .readings, .side) { display: none; }');
    expect(tablet).toContain('[data-screen="entry"] .crumb { display: flex; }');
    // The parts that only a narrow screen has are out of sight on a wide one.
    expect(wide).toContain(".lists, .crumb, .about, .proof, .charts .value, .readout, .printed { display: none; }");
  });

  it("gives a finger about 44 pixels on every button and link", () => {
    expect(tablet).toMatch(/\.crumb \.back \{ min-width: 0; height: 44px;/);
    expect(tablet).toContain(".steps button { width: 44px; height: 44px; }");
    // Where the sign itself is smaller, the space around it belongs to it.
    const around = [[".under::before", 22, 11], [".pill::before", 34, 6], [".seg button::before", 36, 4], [".info::before", 28, 8]] as const;
    for (const [rule, height, more] of around) {
      const inset = Number(tablet.match(new RegExp(`${rule.replace(/[.:]/g, "\\$&")} \\{ content: ""; position: absolute; inset: -(\\d+)px`))?.[1]);
      expect(inset, rule).toBe(more);
      expect(height + 2 * inset, rule).toBeGreaterThanOrEqual(44);
    }
    expect(phone).toContain(".theme-switch { width: 44px; height: 44px;");
    // The name of a small chart is a line of 23 pixels, and opens the list of readings.
    expect(tablet).toContain('.names .name::before { content: ""; position: absolute; inset: -11px 0; }');
    expect(phone).toContain(".switch { min-height: 48px; }");
  });
});

describe("a box that opens from a button", () => {
  const [touch, phone] = [media("(pointer: coarse)"), media("(max-width: 760px)")];
  const height = (rules: string, rule: string) => Number(rules.match(new RegExp(`\\n *${rule.replace(/[.:()]/g, "\\$&")} \\{[^}]*?(?:min-)?height: (\\d+)px`))?.[1]);

  it("has rows for a finger on every touch screen, and larger ones on a phone", () => {
    expect([height(wide, ".option"), height(touch, ".option"), height(phone, ".option")]).toEqual([34, 44, 48]);
    expect([height(phone, ".month"), height(phone, ".calendar .tool")]).toEqual([44, 44]);
    // A date has its name over it, and all of the box around both of them can be pressed.
    const [name, date] = [wide.match(/\n\.ends label \{[^}]*line-height: (\d+)px/), wide.match(/\n\.ends input \{[^}]*height: (\d+)px/)].map((found) => Number(found?.[1]));
    const [, above, below] = touch.match(/\.ends label \{ padding-block: (\d+)px (\d+)px/)!.map(Number);
    expect(name + date + above + below).toBe(59);
    // The rules for a finger come first, so that those for a phone have the last word.
    expect(css.indexOf("@media (pointer: coarse)")).toBeLessThan(css.indexOf("@media (max-width: 760px)"));
  });

  it("is a sheet at the foot of a phone's screen, and stands free on a wide one", () => {
    expect(wide).toMatch(/\n\.layer \{ position: fixed; inset: auto;/);
    expect(phone).toMatch(/\n {2}\.layer \{ inset: auto 0 0; width: 100%;/);
    expect(phone).toContain("env(safe-area-inset-bottom)");
  });

  it("holds its shape while it closes, when it isn't open any more but still in sight", () => {
    expect(wide.match(/\n\.menu\[open\] \{([^}]*)\}/)?.[1].trim()).toBe("display: flex;");
    expect(phone).toMatch(/\.layer \{[^}]*display 0\.24s allow-discrete;/);
  });

  it("has a field that a phone doesn't zoom in on", () => {
    expect(phone).toMatch(/\n {2}\.ends input \{[^}]*font-size: 16px;/);
  });

  it("keeps its height when the months of a year take the place of the days", () => {
    const [, head] = wide.match(/\n\.calendar th \{ height: (\d+)px;/)!;
    const [, more] = wide.match(/\n\.other \{[^}]*height: calc\((\d+)px \+ 6 \* var\(--week\)\)/)!;
    const [, gap] = wide.match(/\n\.calendar table \{[^}]*border-spacing: 0 (\d+)px/)!;
    // A gap stands over and under each of the seven rows of the table.
    expect(Number(more)).toBe(Number(head) + 8 * Number(gap));
  });
});

describe("a printed page", () => {
  const print = media("print");

  it("leaves out the menu and the controls", () => {
    const hidden = print.match(/\n  (\.bar, [^{]*) \{ display: none; \}/)?.[1] ?? "";
    for (const part of [".bar", ".info", ".cta", ".tip", ".hint", ".layer[open]", ".switch", ".printed :is(.pill, .steps)"]) expect(hidden.split(/, (?![^(]*\))/), part).toContain(part);
  });

  it("has a well as a sheet of its own, in the place of the lists and the charts on screen", () => {
    expect(print).toContain("#view-explore > :not(h1, .printed)");
    expect(print).toContain(".printed { display: block;");
    expect(page).toContain('<div class="printed" id="printed"></div>');
    // The canvases are laid out for the screen, and a printer gets the charts as one picture.
    expect(code["./wells.ts"]).toContain("if (paper()) return sheet();");
  });
});
