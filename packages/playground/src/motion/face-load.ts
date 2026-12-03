/** Owns one face tracker across camera restarts and Face toggles. */
export class FaceLoad<Tracker> {
  private pending?: Promise<void> | undefined;

  tracker: Tracker | null = null;

  wanted = false;

  error: string | undefined;

  constructor(private readonly load: () => Promise<Tracker>) {}

  get loading(): boolean {
    return this.pending !== undefined;
  }

  look(wanted: boolean): Promise<void> {
    this.wanted = wanted;
    if (!wanted || this.tracker) {
      return Promise.resolve();
    }
    this.pending ??= this.start();
    return this.pending;
  }

  private async start(): Promise<void> {
    this.error = undefined;
    // Defer calling the loader until the promise is registered.
    await Promise.resolve();
    try {
      this.tracker = await this.load();
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.pending = undefined;
    }
  }
}
