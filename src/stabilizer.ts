import type { GestureLabel } from "./types";

/**
 * Keeps the on-screen label from flickering.
 * A new gesture must win several recent frames before it replaces the current one.
 * Mixed frames surface as "uncertain" instead of jumping between classes.
 */
export class LabelStabilizer {
  private history: GestureLabel[] = [];
  private current: GestureLabel = "none";

  constructor(private readonly size = 7) {}

  push(label: GestureLabel): GestureLabel {
    this.history.push(label);
    if (this.history.length > this.size) this.history.shift();

    const counts = new Map<GestureLabel, number>();
    for (const item of this.history) counts.set(item, (counts.get(item) ?? 0) + 1);

    let best: GestureLabel = this.current;
    let bestN = -1;
    for (const [name, count] of counts) {
      if (count > bestN) {
        best = name;
        bestN = count;
      }
    }

    const idle = this.current === "none" || this.current === "uncertain";
    if (idle && this.history.length >= 3 && bestN >= 3 && best !== "uncertain") {
      this.current = best;
      return this.current;
    }
    if (!idle && best !== this.current && best !== "none" && best !== "uncertain" && bestN >= 5) {
      this.current = best;
      return this.current;
    }
    if (best === "none" && bestN >= 4 && this.current !== "none") {
      this.current = "none";
      return this.current;
    }
    if ((counts.get(this.current) ?? 0) >= 2) return this.current;
    if (this.history.length >= 5) return "uncertain";
    return this.current;
  }

  reset(): void {
    this.history = [];
    this.current = "none";
  }
}
