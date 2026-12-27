import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "./style.css";

import { loadField } from "./data";
import { el, tie } from "./dom";
import { readColours } from "./draw";
import { renderEvidence } from "./evidence";
import { parseHash, THEME_KEY, themeSwitch, type Theme, type View } from "./model";
import { renderOverview } from "./overview";
import { Places } from "./places";
import { renderRules } from "./rules";
import { explain } from "./tooltip";
import type { Field } from "./types";
import { bindWells, introduce, keepWells, leaveWells, openWells, redrawWells, type Kept } from "./wells";
import { SAID } from "./words";

const root = document.documentElement;
const NAME = "Sensor anomaly detection for oil wells";
const TITLES: Record<View, string> = { overview: "", explore: "Wells", rules: "Rules", evidence: "Evidence" };

/** Where a visitor was on a page: how far down it stood, and what else the page of a well had on it. */
interface Place {
  top: number;
  well: Kept | null;
}
const places = new Places<Place>(history, () => ({ top: scrollY, well: root.dataset.page === "explore" ? keepWells() : null }));
/** Where the places are kept while the page is reloaded or another site is open. */
const PLACES_KEY = "vws-places";

/** The field file, once it is here, and the promise of it. */
let field: Field | null = null;
let data = load();

async function load(): Promise<Field> {
  // The drawings are lettered in the page's own type, so they wait for it, and use the next in line if it can't be had.
  const type = ["400 13px", "500 14px"].map((font) => document.fonts.load(font + " 'IBM Plex Sans'"));
  [field] = await Promise.all([loadField(), Promise.allSettled(type)]);
  return field;
}

let lastView: View | null = null;
/** How many times the page has turned. A turn that waits for its data gives way to a later one. */
let turns = 0;
/** The pages that have been filled in. */
const filled = new Set<View>(["overview"]);

/** Turns to the page that the address names. What needs no data is there at once, and the rest waits out of sight. A new page starts at its top or at the part that is asked for, and one that a visitor comes back to starts where they left it. */
async function show(place: Place | null): Promise<void> {
  const mine = ++turns;
  const route = parseHash(location.hash);
  root.dataset.page = route.view;
  document.querySelectorAll<HTMLElement>("[data-view]").forEach((a) => {
    if (a.dataset.view === route.view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const name = route.well && SAID[route.well] ? route.well : TITLES[route.view];
  document.title = (name ? name + ", " : "") + NAME;
  if (!place && (route.view !== lastView || (route.view !== "explore" && !route.section))) scrollTo(0, 0);
  lastView = route.view;
  const section = place ? undefined : route.section;
  document.body.classList.toggle("waiting", !filled.has(route.view));
  if (route.view === "explore") introduce(route);
  else leaveWells();
  if (route.view === "evidence") renderEvidence(section);
  else {
    const field = await data;
    readColours();
    if (route.view === "explore") await openWells(field, route, place?.well);
    else if (route.view === "rules") renderRules(field, section);
    else renderOverview(field);
  }
  if (mine !== turns) return;
  filled.add(route.view);
  document.body.classList.remove("waiting");
  if (place) scrollTo(0, place.top);
}

const onScreen = (): Theme => (root.dataset.theme === "light" ? "light" : "dark");
const switches = () => document.querySelectorAll<HTMLButtonElement>(".theme-switch");

function setTheme(theme: Theme): void {
  root.dataset.theme = theme;
  for (const button of switches()) {
    button.setAttribute("aria-label", themeSwitch(theme).label);
  }
}

/** Draws the page on screen again, in new colours or at a new width. */
function redraw(): void {
  if (!field) return;
  readColours();
  const { view } = parseHash(location.hash);
  if (view === "overview") renderOverview(field);
  if (view === "explore") redrawWells();
  if (view === "rules") renderRules(field);
}

/** Says over the page that its data couldn't be had, with a button that asks for the same address again. */
function failed(error: unknown, hash: string): void {
  console.error(error);
  const again = el("button", "pill", "Try again");
  again.type = "button";
  again.onclick = () => {
    if (!field) data = load();
    if (location.hash === hash) turn(null);
    else location.hash = hash;
  };
  const says = el("p", "failed-load", "The data couldn't be loaded.", again);
  says.setAttribute("role", "alert");
  document.querySelector(".failed-load")?.remove();
  document.body.prepend(says);
}

function turn(place: Place | null): void {
  const { hash } = location;
  show(place).then(() => document.querySelector(".failed-load")?.remove(), (error: unknown) => failed(error, hash));
}

/** Keeps the places of a visitor through a reload, and takes over from the browser, which would scroll before the page is filled. */
function bindPlaces(): void {
  history.scrollRestoration = "manual";
  try {
    places.load(sessionStorage.getItem(PLACES_KEY) ?? "[]");
  } catch {
    // Storage is blocked: every page then starts at its top after a reload.
  }
  addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(PLACES_KEY, places.save());
    } catch {
      // The same.
    }
  });
  addEventListener("popstate", () => turn(places.arrived()));
}

function bindTheme(): void {
  setTheme(onScreen());
  for (const button of switches()) {
    explain(button, () => [el("p", null, themeSwitch(onScreen()).tip)]);
    button.onclick = () => {
      const { next } = themeSwitch(onScreen());
      setTheme(next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // Storage is blocked: the choice lasts until the page is reloaded.
      }
      redraw();
    };
  }
  let screen: Theme = "dark";
  addEventListener("beforeprint", () => {
    screen = onScreen();
    document.body.classList.add("paper");
    setTheme("light");
    redraw();
  });
  addEventListener("afterprint", () => {
    document.body.classList.remove("paper");
    setTheme(screen);
    redraw();
  });
}

/** The part of the page that stands at the top of the screen, and where on it the top is, as a share of its height. */
function atTop(): { part: Element; share: number } | null {
  const bar = 60;
  for (const part of document.querySelectorAll(`#view-${root.dataset.page} [id]`)) {
    const { top, bottom, height } = part.getBoundingClientRect();
    if (height && bottom > bar) return { part, share: (bar - top) / height };
  }
  return null;
}

/** Draws the page again when it gets another width, as when a phone is turned, and keeps what stood at its top there. */
function bindWidth(): void {
  let wait = 0;
  let width = innerWidth;
  let held: ReturnType<typeof atTop> = null;
  addEventListener("scroll", () => {
    if (innerWidth === width) held = scrollY ? atTop() : null;
  }, { passive: true });
  addEventListener("resize", () => {
    // A phone's address bar changes the height as the page scrolls. Only a new width needs a new drawing.
    if (innerWidth === width) return;
    clearTimeout(wait);
    wait = setTimeout(() => {
      redraw();
      width = innerWidth;
      if (!held?.part.isConnected) return;
      const { top, height } = held.part.getBoundingClientRect();
      if (height) scrollBy(0, top + held.share * height - 60);
    }, 120);
  });
}

document.querySelectorAll("p").forEach(tie);
bindTheme();
bindWidth();
bindWells(() => places.step());
bindPlaces();
turn(places.arrived());
