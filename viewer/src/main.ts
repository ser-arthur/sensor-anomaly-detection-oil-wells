import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "./style.css";

import { loadField } from "./data";
import { el } from "./dom";
import { readColours } from "./draw";
import { renderEvidence } from "./evidence";
import { parseHash, THEME_KEY, themeSwitch, type Theme, type View } from "./model";
import { renderOverview } from "./overview";
import { renderRules } from "./rules";
import type { Field } from "./types";
import { bindWells, introduce, leaveWells, openWells, redrawWells } from "./wells";

const root = document.documentElement;
const NAME = "Sensor anomaly detection for oil wells";
const TITLES: Record<View, string> = { overview: "", explore: "Wells", rules: "Rules", evidence: "Evidence" };

/** The field file, once it is here, and the promise of it. */
let field: Field | null = null;
const data = load();

async function load(): Promise<Field> {
  // The drawings are lettered in the page's own type, so they wait for it, and use the next in line if it can't be had.
  const type = ["400 13px", "500 14px"].map((font) => document.fonts.load(font + " 'IBM Plex Sans'"));
  [field] = await Promise.all([loadField(), Promise.allSettled(type)]);
  return field;
}

let lastView: View | null = null;
/** The pages that have been filled in. */
const filled = new Set<View>(["overview"]);

/** Turns to the page that the address names. What needs no data is there at once, and the rest waits out of sight. */
async function show(scroll: boolean): Promise<void> {
  const route = parseHash(location.hash);
  root.dataset.page = route.view;
  document.querySelectorAll<HTMLElement>("[data-view]").forEach((a) => {
    if (a.dataset.view === route.view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const name = route.view === "explore" ? (route.well ?? "Wells") : TITLES[route.view];
  document.title = (name ? name + ", " : "") + NAME;
  if (scroll && (route.view !== lastView || (route.view !== "explore" && !route.section))) scrollTo(0, 0);
  lastView = route.view;
  document.body.classList.toggle("waiting", !filled.has(route.view));
  if (route.view === "explore") introduce(route);
  else leaveWells();
  if (route.view === "evidence") renderEvidence(route.section);
  else {
    const field = await data;
    readColours();
    if (route.view === "explore") await openWells(field, route);
    else if (route.view === "rules") renderRules(field, route.section);
    else renderOverview(field);
  }
  filled.add(route.view);
  if (root.dataset.page === route.view) document.body.classList.remove("waiting");
}

const onScreen = (): Theme => (root.dataset.theme === "light" ? "light" : "dark");
const switches = () => document.querySelectorAll<HTMLButtonElement>(".theme-switch");

function setTheme(theme: Theme): void {
  root.dataset.theme = theme;
  for (const button of switches()) {
    button.setAttribute("aria-label", themeSwitch(theme).label);
    button.title = themeSwitch(theme).tip;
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

function failed(error: unknown): void {
  document.querySelector(".failed-load")?.remove();
  document.body.prepend(el("p", "failed-load", "The data could not be loaded. " + String(error)));
}

function bindTheme(): void {
  setTheme(onScreen());
  for (const button of switches()) {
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

function bindWidth(): void {
  let wait = 0;
  let width = innerWidth;
  addEventListener("resize", () => {
    // A phone's address bar changes the height as the page scrolls. Only a new width needs a new drawing.
    if (innerWidth === width) return;
    width = innerWidth;
    clearTimeout(wait);
    wait = setTimeout(redraw, 120);
  });
}

bindTheme();
bindWidth();
bindWells();
addEventListener("hashchange", () => show(true).catch(failed));
show(false).catch(failed);
