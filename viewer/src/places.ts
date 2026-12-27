// Where a visitor was at each step of the browser's history, so that the way back leads to what was on screen. The address of
// a step says which page and which reading were open. What it leaves out, such as how far down the page stood, is kept here.

/** The part of the browser's history that is used. */
export interface Steps {
  readonly state: unknown;
  pushState(state: unknown, unused: string): void;
  replaceState(state: unknown, unused: string): void;
}

export class Places<Place> {
  private places = new Map<number, Place>();
  /** The number of the step that is on screen, and the highest one in use. */
  private here: number | null = null;
  private last = 0;

  /** `look` tells what is on screen now. */
  constructor(
    private readonly steps: Steps,
    private readonly look: () => Place,
  ) {}

  /** Notes what was on screen, once the browser has gone to another step, and returns what that one showed when it was left. A step that is new has nothing to return. */
  arrived(): Place | null {
    this.note();
    const { step } = (this.steps.state ?? {}) as { step?: number };
    if (step == null) {
      this.number((state) => this.steps.replaceState(state, ""));
      return null;
    }
    this.here = step;
    this.last = Math.max(this.last, step);
    return this.places.get(step) ?? null;
  }

  /** Adds a step for what is about to open on the same page, so that the way back leads to what is on screen now. Returns whether the browser allows it, which it may not in a frame. */
  step(): boolean {
    this.note();
    return this.number((state) => this.steps.pushState(state, ""));
  }

  /** Every place as a text that outlives the page, and the way to take one up again. */
  save(): string {
    this.note();
    return JSON.stringify([...this.places]);
  }

  load(saved: string): void {
    this.places = new Map(JSON.parse(saved) as [number, Place][]);
    this.last = Math.max(0, ...this.places.keys());
  }

  private note(): void {
    if (this.here != null) this.places.set(this.here, this.look());
  }

  private number(write: (state: { step: number }) => void): boolean {
    const step = this.last + 1;
    try {
      write({ step });
    } catch {
      this.here = null;
      return false;
    }
    this.here = this.last = step;
    return true;
  }
}
