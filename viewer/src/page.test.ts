import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { heightOf } from "./drops";
import { alarmOn } from "./alarms";
import { exampleHeight } from "./examples";
import { alarmHash, exploreHash, parseHash, REPO, trustAt } from "./model";
import { mapHeight } from "./overview";
import css from "./style.css?raw";
import { dayIn, field, well } from "./testdata";

const code = import.meta.glob<string>(["./*.ts", "!./*.test.ts"], { eager: true, query: "?raw", import: "default" });
const source = Object.values(code).join("\n");
const all = (text: string, found: RegExp) => [...text.matchAll(found)].map((m) => m[1]);
/** The rules of the style sheet for a kind of screen. */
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
  it("are each drawn once, and each used", () => {
    const drawn = all(page, /<symbol id="i-([\w-]+)"/g);
    const used = [...all(page, /href="#i-([\w-]+)"/g), ...all(source, /icon\("([\w-]+)"\)/g)];
    expect(drawn).toHaveLength(9);
    expect(new Set(drawn).size).toBe(drawn.length);
    expect([...new Set(used)].sort()).toEqual([...drawn].sort());
  });
});

describe("the buttons for how much of a record to show", () => {
  it("show as many days as they say", () => {
    const buttons = [...page.matchAll(/data-r="(\w+)">([^<]+)</g)].map(([, days, says]) => [says, days]);
    const days = (n: number, unit: number) => String(Math.floor(n * unit));
    expect(buttons).toEqual([["Whole record", "all"], ["2 years", days(2, 365)], ["6 months", days(6, 365 / 12)]]);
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
    const [wide, tablet, phone] = [css.slice(0, css.indexOf("@media")), media("(max-width: 1100px)"), media("(max-width: 760px)")];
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

describe("a phone", () => {
  it("has a handle on the sheet that works from the keyboard", () => {
    expect(page.match(/<(\w+)[^>]*id="sheet-handle"/)?.[1]).toBe("button");
  });

  it("gives the buttons in the sheet and the theme switch 44 pixels, and reaches as far around the words of a link", () => {
    expect(media("(max-width: 1100px)")).toContain(".sheet .steps button { min-height: 44px; }");
    expect(media("(max-width: 1100px)")).toContain(".sheet .tool { width: 44px; height: 44px;");
    expect(media("(max-width: 1100px)")).toMatch(/\.under::before[^{]*\{ content: ""; position: absolute; inset: -11px 0; \}/);
    expect(media("(max-width: 760px)")).toContain(".theme-switch { width: 44px; height: 44px;");
  });
});

describe("a printed page", () => {
  it("leaves out the menu and the controls, and has the reading in full", () => {
    const print = media("print");
    expect(print).toMatch(/\.bar, \.picker, \.range, \.cta, \.tip, #over \{ display: none; \}/);
    expect(print).toMatch(/\.side \{ position: static; max-height: none; \}/);
  });
});
