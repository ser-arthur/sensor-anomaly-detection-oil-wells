// A list of choices that opens from a button. The one that stands now has a tick. The arrow keys go from choice to choice, and
// typing the first letters of one leads to it.
import { el, fades, icon } from "./dom";
import { Layer } from "./layer";

export interface Choice {
  value: string;
  name: string;
  icon?: string;
  /** The unit of a reading. */
  unit?: string;
  /** What tells it from the others, on a line of its own. */
  says?: string;
  /** Why it can't be chosen now. */
  taken?: string;
}

export interface Menu {
  /** What is being chosen. */
  title: string;
  /** The value that stands now. */
  now: string;
  groups: { name?: string; choices: Choice[] }[];
}

/** Where a key leads to from a place in a list, which goes round at its ends. Nothing for a key that does something else. */
export function stepTo(key: string, at: number, length: number): number | null {
  if (key === "ArrowDown") return (at + 1) % length;
  if (key === "ArrowUp") return (Math.max(at, 0) - 1 + length) % length;
  return key === "Home" ? 0 : key === "End" ? length - 1 : null;
}

/** The next name that begins with what was typed, or that has a word which does. The same letter typed again leads from one such name to the next. */
export function nameFrom(names: string[], typed: string, at: number): number | null {
  const find = (start: string, from: number) => {
    const order = names.map((_, i) => (from + i + names.length) % names.length);
    const begins = (test: (name: string) => boolean) => order.find((i) => test(names[i].toLowerCase()));
    return begins((name) => name.startsWith(start)) ?? begins((name) => name.split(/[ -]/).some((word) => word.startsWith(start)));
  };
  const text = typed.toLowerCase();
  const again = [...text].every((letter) => letter === text[0]);
  return (text.length > 1 ? find(text, at) : undefined) ?? (again ? find(text[0], at + 1) : undefined) ?? null;
}

/** How long a pause ends a typed word, in milliseconds. */
const PAUSE = 700;

let layer: Layer | null = null;

/** Opens a list of choices from a button. `pick` is called where another one than the present one is chosen. */
export function openMenu(button: HTMLElement, { title, now, groups }: Menu, pick: (value: string) => void): void {
  if (!layer) {
    const box = el("dialog", "menu");
    document.body.append(box);
    layer = new Layer(box, { over: false, edge: "left" });
  }
  const { box } = layer;
  const one = ({ value, name, icon: sign, unit, says, taken }: Choice) => {
    const b = el("button", "option", sign && icon(sign), el("span", null, name, unit && el("small", null, unit), (taken ?? says) && el("small", "says", taken ?? says)), value === now && icon("check"));
    b.type = "button";
    b.tabIndex = -1;
    b.disabled = !!taken;
    b.dataset.value = value;
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(value === now));
    b.onclick = () => {
      layer!.close();
      if (value !== now) pick(value);
    };
    return b;
  };
  const list = el("div", "options");
  for (const { name, choices } of groups) {
    const group = el("div", null, name && el("h3", null, name), ...choices.map(one));
    group.setAttribute("role", "group");
    if (name) group.setAttribute("aria-label", name);
    list.append(group);
  }
  list.setAttribute("role", "listbox");
  for (const labelled of [box, list]) labelled.setAttribute("aria-label", title);
  const all = [...list.querySelectorAll<HTMLButtonElement>(".option:not(:disabled)")];
  const names = groups.flatMap(({ choices }) => choices.filter(({ taken }) => !taken).map(({ name }) => name));
  const at = () => all.indexOf(document.activeElement as HTMLButtonElement);
  let [typed, when] = ["", 0];
  list.onkeydown = (ev) => {
    // The browser goes on from the button to what lies beside it.
    if (ev.key === "Tab") return layer!.close();
    let to = stepTo(ev.key, at(), all.length);
    if (to == null && ev.key.length === 1 && ev.key !== " " && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      typed = ev.timeStamp - when > PAUSE ? ev.key : typed + ev.key;
      when = ev.timeStamp;
      to = nameFrom(names, typed, at());
    }
    if (to == null) return;
    ev.preventDefault();
    all[to].focus();
  };
  // The choice under the pointer is the one that the keyboard goes on from.
  list.onpointermove = (ev) => ev.pointerType === "mouse" && (ev.target as HTMLElement).closest<HTMLElement>(".option:not(:disabled)")?.focus({ preventScroll: true });
  box.replaceChildren(layer.head(el("h2", null, title)), list);
  fades(list);
  layer.open(button);
  const chosen = all.find((b) => b.dataset.value === now) ?? all[0];
  if (chosen.offsetTop + chosen.offsetHeight > list.clientHeight) list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2;
  chosen.focus({ preventScroll: true });
}
