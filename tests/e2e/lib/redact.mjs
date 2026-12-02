// Nothing that signs a user in or opens the project may reach the console or a file in the evidence folder, also when a step fails.
// Two layers: exact values registered when they are created (sign-in code, link token, keys), and patterns for the same things in URLs.
const secrets = new Set();

/** Remember a value that must never be printed or saved. Short values are ignored (they would mangle ordinary text). */
export function registerSecret(value) {
  if (typeof value === "string" && value.length >= 6) secrets.add(value);
}

const URL_PARAM = /([?&#;](?:token_hash|token|code|otp|access_token|refresh_token)=)[^&\s"'#)]*/gi;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;

export function redact(text) {
  let s = String(text ?? "");
  s = s.replace(URL_PARAM, "$1[redacted]").replace(JWT, "[jwt]");
  for (const v of secrets) s = s.split(v).join("[redacted]");
  return s;
}

/** Same for a value that is about to be written as JSON. */
export const redactJson = (data) => redact(JSON.stringify(data, null, 2));

/** A URL without its query or fragment: safe to show. */
export function bareUrl(u) {
  try { const x = new URL(u); return `${x.origin}${x.pathname}`; } catch { return "(unparsable url)"; }
}
