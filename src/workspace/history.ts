export interface Location {
  path: string;
  /** 1-based source line at the top of the view. */
  line: number;
}

/** Back and forward through the files visited by following links (like a browser). */
export class NavHistory {
  private readonly back: Location[] = [];
  private readonly forward: Location[] = [];
  private readonly limit: number;

  constructor(limit = 50) {
    this.limit = limit;
  }

  get canGoBack(): boolean {
    return this.back.length > 0;
  }

  get canGoForward(): boolean {
    return this.forward.length > 0;
  }

  /** Record where the reader was before navigating away. Clears the forward list. */
  push(from: Location): void {
    const last = this.back.at(-1);
    if (last?.path !== from.path || last.line !== from.line) this.back.push(from);
    if (this.back.length > this.limit) this.back.shift();
    this.forward.length = 0;
  }

  /** The location to go back to, given where the reader is now. */
  goBack(now: Location | null): Location | null {
    const to = this.back.pop() ?? null;
    if (to && now) this.forward.push(now);
    return to;
  }

  goForward(now: Location | null): Location | null {
    const to = this.forward.pop() ?? null;
    if (to && now) this.back.push(now);
    return to;
  }

  /** Drop entries for a file that no longer exists, or rename them. */
  rename(oldPath: string, newPath: string | null): void {
    for (const list of [this.back, this.forward]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].path !== oldPath) continue;
        if (newPath) list[i] = { ...list[i], path: newPath };
        else list.splice(i, 1);
      }
    }
  }

  clear(): void {
    this.back.length = 0;
    this.forward.length = 0;
  }
}
