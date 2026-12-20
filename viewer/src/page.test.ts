import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import css from "./style.css?raw";

const rail = page.match(/<nav class="rail"[\s\S]*?<\/nav>/)?.[0] ?? "";
const controls = [...rail.matchAll(/<(a|button)\b[^>]*>[\s\S]*?<\/\1>/g)].map((m) => m[0]);

describe("the side menu", () => {
  it("gives each of its icons a name", () => {
    expect(controls).toHaveLength(7);
    expect(controls.filter((c) => /<span class="tip"[^>]*>[A-Z]/.test(c))).toHaveLength(7);
  });

  it("keeps those names apart from the health map's own tooltip, which starts hidden", () => {
    const map = page.match(/<div class="([\w-]+)" id="tip"/)?.[1];
    expect(map).toBe("map-tip");
    expect(css).toMatch(/\.map-tip \{[^}]*display: none/);
    expect(css).not.toMatch(/^\.tip \{[^}]*display: none/m);
  });
});

describe("the reading's drawer", () => {
  it("has a handle that works from the keyboard", () => {
    expect(page.match(/<(\w+)[^>]*id="handle"/)?.[1]).toBe("button");
  });

  it("has a height for each stop, and a summary that is the shortest", () => {
    const peek = Number(css.match(/--peek: (\d+)px/)?.[1]);
    const half = Number(css.match(/--half: (\d+)svh/)?.[1]);
    expect(peek).toBeGreaterThan(0);
    expect((half / 100) * 500).toBeGreaterThan(peek);
    expect(css).toContain('.ex[data-stop="peek"] { --sheet: var(--peek); }');
    expect(css).toContain('.ex[data-stop="full"] .insp { height:');
  });
});

describe("a printed page", () => {
  it("puts the reading after the charts, so the drawer covers nothing", () => {
    const print = css.match(/@media print \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(print).toMatch(/\.insp \{ position: static; height: auto;/);
    const fixed = css.indexOf(".insp { position: fixed");
    expect(fixed).toBeGreaterThan(0);
    expect(css.slice(css.lastIndexOf("@media", fixed), fixed)).toMatch(/^@media screen and /);
  });
});

describe("the flagged table", () => {
  it("shows the date beside the reading at each width where the date column is hidden", () => {
    const narrow = [...css.matchAll(/@container[^{]*\(max-width: (\d+)px\) \{([\s\S]*?)\n\}/g)];
    const hides = narrow.filter(([, , body]) => /\.c-date[^{]*\{ display: none/.test(body));
    expect(narrow.length).toBeGreaterThan(0);
    expect(hides).toHaveLength(1);
    expect(hides[0][2]).toMatch(/\.from \{ display: block/);
  });
});
