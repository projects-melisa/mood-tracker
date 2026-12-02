// Private: lets other modules stop the sync service without importing it (views must not import this).

let epoch = 0;
let holds = 0;
let running: Promise<unknown> | null = null;

/** Anything that may make a running sync wrong bumps this; a run notices at its next request boundary. */
export const currentEpoch = (): number => epoch;
export const bumpEpoch = (): void => { epoch++; };

/** While held, no sync run starts (used while consent is being withdrawn). */
export const syncHeld = (): boolean => holds > 0;
export function holdSync(): () => void {
  holds++;
  let released = false;
  return () => { if (!released) { released = true; holds--; } };
}

export function trackRun(run: Promise<unknown>): void {
  running = run;
  void run.then(() => undefined, () => undefined).then(() => { if (running === run) running = null; });
}

/** Cancels the run in progress, if any, and resolves once it has stopped. */
export async function cancelSyncRuns(): Promise<void> {
  epoch++;
  await running?.then(() => undefined, () => undefined);
}
