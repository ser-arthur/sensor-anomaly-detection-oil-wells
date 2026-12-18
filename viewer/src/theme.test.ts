import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { THEME_KEY, themeSwitch } from "./model";
import css from "./style.css?raw";

// ---- The theme a visitor opens in ----

// The script in the page's head, run as the browser runs it, against a stand-in for storage and the page.
const head = page.slice(0, page.indexOf("</head>"));
const scripts = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const opening = page.match(/<html[^>]*data-theme="(\w+)"/)?.[1];

function opensIn(storage: { getItem(key: string): string | null }): string | undefined {
  const documentElement = { dataset: { theme: opening } as Record<string, string | undefined> };
  new Function("localStorage", "document", scripts[0])(storage, { documentElement });
  return documentElement.dataset.theme;
}
const saved = (items: Record<string, string>) => ({ getItem: (key: string) => items[key] ?? null });
const blocked = {
  getItem(): string | null {
    throw new Error("SecurityError: storage is blocked");
  },
};

describe("the theme a visitor opens in", () => {
  it("is read by one script in the head, from the key the switch writes", () => {
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toContain(`"${THEME_KEY}"`);
    expect(head).toContain('<meta name="color-scheme" content="dark">');
    expect(opening).toBe("dark");
  });

  const cases: [string, string, { getItem(key: string): string | null }][] = [
    ["nothing saved", "dark", saved({})],
    ["light chosen with the switch", "light", saved({ [THEME_KEY]: "light" })],
    ["dark chosen with the switch", "dark", saved({ [THEME_KEY]: "dark" })],
    ["a value the switch never writes", "dark", saved({ [THEME_KEY]: "sepia" })],
    ["light saved by another site on the same address", "dark", saved({ theme: "light" })],
    ["storage blocked", "dark", blocked],
  ];
  it.each(cases)("with %s, it is %s", (_, theme, storage) => {
    expect(opensIn(storage)).toBe(theme);
  });

  it("is dark in every case but a visitor's own choice of light", () => {
    expect(cases).toHaveLength(6);
    expect(cases.filter(([, , storage]) => opensIn(storage) === "light")).toHaveLength(1);
  });

  it("has a switch in the side rail and one in the phone's top bar, each offering light at first", () => {
    const buttons = [...page.matchAll(/<button[^>]*\btheme-switch\b[^>]*>/g)].map((m) => m[0]);
    expect(buttons).toHaveLength(2);
    expect(buttons.filter((b) => b.includes('aria-label="Switch to the light theme"'))).toHaveLength(2);
    expect(page.match(/<nav class="rail"[\s\S]*?<\/nav>/)?.[0]).toMatch(/\btheme-switch\b/);
    expect(page.match(/<div class="end-p">[\s\S]*?<\/div>/)?.[0]).toMatch(/\btheme-switch\b/);
  });

  it("can be switched each way, and the switch names the theme it leads to", () => {
    expect(themeSwitch("dark")).toEqual({ next: "light", label: "Switch to the light theme", tip: "Light theme" });
    expect(themeSwitch("light")).toEqual({ next: "dark", label: "Switch to the dark theme", tip: "Dark theme" });
  });
});

// ---- The colours of each theme ----

/** The custom properties a rule in style.css sets, by name. */
function tokens(selector: string): Map<string, string> {
  const at = css.indexOf(selector + " {");
  if (at < 0) throw new Error(`style.css has no rule for ${selector}`);
  const body = css.slice(at + selector.length + 2, css.indexOf("}", at));
  return new Map([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
const dark = tokens(":root");
const light = tokens(':root[data-theme="light"]');
const THEMES: [string, Map<string, string>][] = [
  ["dark", dark],
  ["light", new Map([...dark, ...light])],
];

const linear = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const luminance = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG 2 contrast ratio. */
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Colour-vision deficiency at full severity (Machado, Oliveira and Fernandes, 2009), in linear RGB.
const SIMULATE: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
function oklab(hex: string, vision: string): number[] {
  const c = linear(hex);
  const [r, g, b] = SIMULATE[vision].map((row) => Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2])));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** How far apart two colours look, as the distance between them in OKLab, times 100. */
const apart = (a: string, b: string, vision: string) => {
  const [p, q] = [oklab(a, vision), oklab(b, vision)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

describe("the colours of each theme", () => {
  it("are all set again by the light theme, apart from type and corner size", () => {
    expect(dark.size).toBe(27);
    expect([...light.keys()].sort()).toEqual([...dark.keys()].filter((k) => !["sans", "mono", "r"].includes(k)).sort());
  });

  it("give text at least 4.5:1 against the page and the panels, in each theme", () => {
    const checked = THEMES.flatMap(([theme, t]) =>
      ["ink", "ink-2", "ink-3"].flatMap((ink) =>
        ["bg", "panel"].map((surface) => [`${theme} ${ink} on ${surface}`, contrast(t.get(ink)!, t.get(surface)!)] as const),
      ),
    );
    expect(checked).toHaveLength(12);
    expect(checked.filter(([, ratio]) => ratio < 4.5)).toEqual([]);
  });

  it("give each trust colour that flags a reading at least 3:1 against the panel it is drawn on", () => {
    const checked = THEMES.flatMap(([theme, t]) =>
      ["t-allocated", "t-suspect", "t-failed"].map((k) => [`${theme} ${k}`, contrast(t.get(k)!, t.get("panel")!)] as const),
    );
    expect(checked).toHaveLength(6);
    expect(checked.filter(([, ratio]) => ratio < 3)).toEqual([]);
  });

  it("keep every pair of trust colours apart, for colour-blind readers too", () => {
    const trust = ["t-valid", "t-allocated", "t-suspect", "t-failed"];
    const pairs = trust.flatMap((a, i) => trust.slice(i + 1).map((b) => [a, b]));
    const checked = THEMES.flatMap(([theme, t]) =>
      pairs.flatMap(([a, b]) =>
        ["normal", "protanopia", "deuteranopia"].map((vision) => {
          const floor = vision === "normal" ? 15 : 8;
          return [`${theme} ${a} and ${b}, ${vision}`, apart(t.get(a)!, t.get(b)!, vision), floor] as const;
        }),
      ),
    );
    expect(checked).toHaveLength(36);
    expect(checked.filter(([, distance, floor]) => distance < floor)).toEqual([]);
  });
});
