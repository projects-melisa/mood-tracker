import type { Strings } from "../i18n";
import { AccountError, AuthFlowError } from "../lib/auth";
import { DataError } from "../lib/data";
import { PushError } from "../lib/push";

/** The lib modules throw coded errors and never text (ARCHITECTURE.md §7). These map the codes to the catalogue. */
export function authMessage(t: Strings, e: unknown) {
  return e instanceof AuthFlowError ? t.authErr[e.code] : t.authErr.unknown;
}

export function accountMessage(t: Strings, e: unknown) {
  if (e instanceof AccountError) return t.accountErr[e.code];
  if (e instanceof AuthFlowError) return t.authErr[e.code];
  return t.accountErr.server;
}

/** For failures that have no code of their own, such as a local storage read that was refused. */
export const genericMessage = (t: Strings) => t.authErr.unknown;

export function pushMessage(t: Strings, e: unknown) {
  return e instanceof PushError ? t.pushErr[e.code] : t.pushErr.server;
}

export function dataMessage(t: Strings, e: unknown) {
  return e instanceof DataError ? t.dataErr[e.code] : t.saveFailed;
}
