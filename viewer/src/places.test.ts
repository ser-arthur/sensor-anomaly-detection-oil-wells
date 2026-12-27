import { describe, expect, it } from "vitest";
import { Places, type Steps } from "./places";

/** A stand-in for the browser's history. A link that is followed adds a step with no state of its own. */
class Browser implements Steps {
  private entries: unknown[] = [null];
  private at = 0;

  constructor(private readonly refuses = false) {}

  get state(): unknown {
    return this.entries[this.at];
  }
  get length(): number {
    return this.entries.length;
  }
  pushState(state: unknown): void {
    if (this.refuses) throw new Error("Not in a frame");
    this.add(state);
  }
  replaceState(state: unknown): void {
    if (this.refuses) throw new Error("Not in a frame");
    this.entries[this.at] = state;
  }
  follow(): void {
    this.add(null);
  }
  go(by: number): void {
    this.at += by;
  }
  private add(state: unknown): void {
    this.entries = [...this.entries.slice(0, this.at + 1), state];
    this.at++;
  }
}

/** A page whose place is one word, such as how far down it stands. */
function page(browser: Browser, saved?: string) {
  const on = { screen: "" };
  const places = new Places(browser, () => on.screen);
  if (saved) places.load(saved);
  return { on, places };
}

describe("the way back", () => {
  it("leads to what each step showed when it was left, and forward again", () => {
    const browser = new Browser();
    const { on, places } = page(browser);
    expect(places.arrived()).toBeNull();
    on.screen = "map, half way down";
    browser.follow();
    expect(places.arrived()).toBeNull();
    on.screen = "well F-12";
    browser.follow();
    expect(places.arrived()).toBeNull();
    on.screen = "rules";
    browser.go(-1);
    expect(places.arrived()).toBe("well F-12");
    on.screen = "well F-12, a year later";
    browser.go(-1);
    expect(places.arrived()).toBe("map, half way down");
    browser.go(1);
    expect(places.arrived()).toBe("well F-12, a year later");
    browser.go(1);
    expect(places.arrived()).toBe("rules");
  });

  it("has a step for what opens on the same page", () => {
    const browser = new Browser();
    const { on, places } = page(browser);
    places.arrived();
    on.screen = "list of findings";
    expect(places.step()).toBe(true);
    on.screen = "one finding";
    expect(places.step()).toBe(true);
    on.screen = "its alarm";
    expect(browser.length).toBe(3);
    browser.go(-2);
    expect(places.arrived()).toBe("list of findings");
    browser.go(1);
    expect(places.arrived()).toBe("one finding");
  });

  it("never gives a new step what an older one showed, after a visitor has gone back and taken another way", () => {
    const browser = new Browser();
    const { on, places } = page(browser);
    places.arrived();
    on.screen = "list";
    places.step();
    on.screen = "first finding";
    browser.go(-1);
    expect(places.arrived()).toBe("list");
    on.screen = "list";
    browser.follow();
    expect(places.arrived()).toBeNull();
    on.screen = "rules";
    browser.go(-1);
    expect(places.arrived()).toBe("list");
    browser.go(1);
    expect(places.arrived()).toBe("rules");
  });

  it("is still there after the page has been loaded again", () => {
    const browser = new Browser();
    const first = page(browser);
    first.places.arrived();
    first.on.screen = "map";
    browser.follow();
    first.places.arrived();
    first.on.screen = "well F-14";
    const second = page(browser, first.places.save());
    expect(second.places.arrived()).toBe("well F-14");
    second.on.screen = "well F-14, one chart less";
    // The numbers go on from the ones in use, so nothing that was kept is written over.
    second.places.step();
    second.on.screen = "an alarm";
    browser.go(-1);
    expect(second.places.arrived()).toBe("well F-14, one chart less");
    browser.go(-1);
    expect(second.places.arrived()).toBe("map");
  });

  it("is given up where the browser refuses to add a step, and the page goes on without it", () => {
    const browser = new Browser(true);
    const { on, places } = page(browser);
    expect(places.arrived()).toBeNull();
    on.screen = "list";
    expect(places.step()).toBe(false);
    on.screen = "one finding";
    expect(places.step()).toBe(false);
    expect(places.arrived()).toBeNull();
    expect(places.save()).toBe("[]");
    expect(browser.length).toBe(1);
  });
});
