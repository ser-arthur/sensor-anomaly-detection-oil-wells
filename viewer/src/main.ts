import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./style.css";

import { readColours } from "./chart";
import { loadField } from "./data";
import { $, el, icon } from "./dom";
import { bindExplore, openExplore, redrawExplore } from "./explore";
import { parseHash, THEME_KEY, themeSwitch, type Theme, type View } from "./model";
import { renderOverview } from "./overview";
import { renderEvidence, renderRules } from "./reference";
import type { Field } from "./types";

const root = document.documentElement;
const TITLES: Record<View, string> = { overview: "Overview", explore: "Explore", evidence: "Evidence", rules: "Rules" };

function crumbs(view: View, detail?: string): void {
  const box = $("crumbs");
  box.textContent = "";
  const parts: [string, boolean][] = [["Volve", true], [TITLES[view], !!detail]];
  if (detail) parts.push([detail, false]);
  parts.forEach(([text, hideOnPhone], i) => {
    if (i) {
      const chevron = icon("chev-r");
      if (hideOnPhone || parts[i - 1][1]) chevron.classList.add("hide-p");
      box.append(chevron);
    }
    box.append(el(i === parts.length - 1 ? "b" : "span", hideOnPhone ? "hide-p" : null, text));
  });
}

let lastView: View | null = null;

function show(field: Field, scroll: boolean): void {
  readColours();
  const route = parseHash(location.hash);
  document.querySelectorAll<HTMLElement>(".view").forEach((v) => v.classList.toggle("on", v.id === "view-" + route.view));
  document.querySelectorAll<HTMLElement>("[data-view]").forEach((a) => {
    if (a.dataset.view === route.view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  document.title = (route.view === "overview" ? "" : TITLES[route.view] + ", ") + "Volve Well Surveillance";
  if (route.view === "explore") {
    crumbs("explore", route.well);
    openExplore(field, route).then(() => crumbs("explore", parseHash(location.hash).well));
  } else if (route.view === "evidence") {
    crumbs("evidence");
    renderEvidence(route.section);
  } else if (route.view === "rules") {
    crumbs("rules");
    renderRules(field, route.section);
  } else {
    crumbs("overview");
    renderOverview(field);
  }
  if (scroll && (route.view !== lastView || !route.section) && route.view !== "explore") window.scrollTo(0, 0);
  if (scroll && route.view === "explore" && lastView !== "explore") window.scrollTo(0, 0);
  lastView = route.view;
}

const onScreen = (): Theme => (root.dataset.theme === "light" ? "light" : "dark");

/** The theme switches: one in the side rail, and one in the top bar on phones, where the rail is hidden. */
const switches = () => document.querySelectorAll<HTMLButtonElement>(".theme-switch");

/** Puts a theme on screen, and labels each switch with the theme it leads to. */
function setTheme(theme: Theme): void {
  root.dataset.theme = theme;
  const offer = themeSwitch(theme);
  for (const button of switches()) button.setAttribute("aria-label", offer.label);
  $("theme-tip").textContent = offer.tip;
}

function redraw(field: Field): void {
  readColours();
  const view = parseHash(location.hash).view;
  if (view === "overview") renderOverview(field);
  if (view === "explore") redrawExplore();
}

async function start(): Promise<void> {
  setTheme(onScreen());
  const [field] = await Promise.all([
    loadField(),
    Promise.all(["400 13px 'IBM Plex Sans'", "500 14px 'IBM Plex Sans'", "400 11px 'IBM Plex Mono'", "500 13px 'IBM Plex Mono'"].map((f) => document.fonts.load(f))),
  ]);
  bindExplore();
  addEventListener("hashchange", () => show(field, true));
  let wait = 0;
  addEventListener("resize", () => {
    clearTimeout(wait);
    wait = setTimeout(() => redraw(field), 120);
  });
  for (const button of switches()) {
    button.onclick = () => {
      const next = themeSwitch(onScreen()).next;
      setTheme(next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // Storage is blocked: the choice lasts until the page is reloaded.
      }
      redraw(field);
    };
  }
  // Paper is white, so the page prints in the light theme, charts included, then returns to the theme on screen.
  let beforePrint: Theme = "dark";
  addEventListener("beforeprint", () => {
    beforePrint = onScreen();
    setTheme("light");
    redraw(field);
  });
  addEventListener("afterprint", () => {
    setTheme(beforePrint);
    redraw(field);
  });
  show(field, false);
  document.body.classList.add("ready");
}

start().catch((error: unknown) => {
  const box = el("div", "failed-load");
  box.append(el("b", null, "The data could not be loaded."), el("span", null, String(error)));
  document.body.prepend(box);
});
