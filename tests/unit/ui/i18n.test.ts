import { describe, expect, it } from "vitest";
import { EMOTION_DEFS, STRINGS, stringsFor, tpl, word } from "../../../src/i18n";
import { EMOTIONS } from "../../../src/moods";

/** All leaf strings of a (nested) strings object, with a dotted path. */
function leaves(v: unknown, path = ""): [string, string][] {
  if (typeof v === "string") return [[path, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => leaves(x, `${path}[${i}]`));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => leaves(x, path ? `${path}.${k}` : k));
  return [];
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("catalogue completeness", () => {
  it("both modes have the same keys and placeholders, and no empty text", () => {
    const local = new Map(leaves(stringsFor("local")));
    const account = new Map(leaves(stringsFor("account")));
    expect([...account.keys()].sort()).toEqual([...local.keys()].sort());
    for (const [k, v] of local) {
      expect(v.trim(), `local ${k}`).not.toBe("");
      expect(account.get(k)!.trim(), `account ${k}`).not.toBe("");
      expect(placeholders(account.get(k)!), `placeholders of ${k}`).toEqual(placeholders(v));
    }
  });

  it("STRINGS is the local-mode catalogue", () => {
    expect(STRINGS).toEqual(stringsFor("local"));
  });

  it("the UI is Indonesian only: no language choice is left in the catalogue", () => {
    expect(STRINGS).not.toHaveProperty("language");
    expect(STRINGS.today).toBe("Hari ini");
  });

  it("tpl fills named placeholders and leaves unknown ones alone", () => {
    expect(tpl("Hai {name}, sisa {n} {x}", { name: "Ada", n: 3 })).toBe("Hai Ada, sisa 3 {x}");
  });
});

describe("PR-10: text that depends on the mode", () => {
  const ONLY_HERE = /hanya (disimpan )?di perangkat ini/i;

  it("account mode never claims data stays only on this device", () => {
    for (const [k, v] of leaves(stringsFor("account"))) expect(v, k).not.toMatch(ONLY_HERE);
  });
  it("local mode still says so, so the two modes really differ", () => {
    expect(leaves(stringsFor("local")).some(([, v]) => ONLY_HERE.test(v))).toBe(true);
    expect(stringsFor("local").dataHint).not.toBe(stringsFor("account").dataHint);
    expect(stringsFor("local").offline).not.toBe(stringsFor("account").offline);
  });
});

describe("round 1 wording (D17, D19)", () => {
  it("withdrawing consent says the account stays and reminders are turned off, not that they stay on", () => {
    expect(STRINGS.withdrawBody).toContain("Akunmu tetap ada. Pengingat dimatikan sampai kamu setuju lagi.");
    expect(STRINGS.withdrawBody).not.toMatch(/pengingat tetap aktif/i);
  });

  // "quota" is one code for two causes (a full disk, or the server's entry and rate limits), so the text names both and promises nothing.
  it("the sync quota message covers a full device and a server limit, and says to free space or try later", () => {
    expect(STRINGS.syncErr.quota).toMatch(/ruang di perangkat/i);
    expect(STRINGS.syncErr.quota).toMatch(/batas/i);
    expect(STRINGS.syncErr.quota).toMatch(/nanti/i);
    expect(STRINGS.syncErr.quota).not.toMatch(/otomatis/i);
  });

  // Activities and reminder times belong to one account (D18); no text may say they follow the person to another account.
  it("the data-on-this-device dialogs say activities and reminder times are not carried across accounts", () => {
    expect(STRINGS.discardBody).toMatch(/aktivitas dan jam pengingat di perangkat ini ikut dibuang/i);
    expect(STRINGS.uploadBody).toMatch(/aktivitas dan jam pengingat/);
    expect(STRINGS.foreignBody).toMatch(/aktivitas serta jam pengingat akun itu tidak ikut terbawa/);
    expect(Object.values(STRINGS).filter((v): v is string => typeof v === "string").join(" ")).not.toMatch(/di semua akun/i);
  });
});

describe("PR-42: no medical claims in UI copy", () => {
  // The PDF report carries its own disclaimer (pdf.about, D32), on page 1 at body size.
  it("only the disclaimers mention diagnosis, therapy, depression or screening", () => {
    const risky = /diagnos|depres|terapi|skrining/i;
    for (const mode of ["local", "account"] as const) {
      for (const [k, v] of leaves(stringsFor(mode))) if (k !== "about" && k !== "pdf.about") expect(v, `${mode}.${k}`).not.toMatch(risky);
    }
  });
});

describe("emotion definitions (P1 #3)", () => {
  const all = Object.values(EMOTIONS).flat();

  it("has 40 emotion words", () => expect(all).toHaveLength(40));

  it("every word has a definition", () => {
    for (const w of all) expect(EMOTION_DEFS[w]?.trim(), w).toBeTruthy();
  });

  it("has no definitions for words that are not emotions", () => {
    expect(Object.keys(EMOTION_DEFS).sort()).toEqual([...all].sort());
  });

  it("words translate, custom words pass through", () => {
    expect(word("calm")).toBe("tenang");
    expect(word("my own word")).toBe("my own word");
  });
});

describe("strategy suggestions (P1 #2)", () => {
  it("never claim proof: no 'terbukti' anywhere in the UI text", () => {
    for (const mode of ["local", "account"] as const) {
      for (const [k, v] of leaves(stringsFor(mode))) expect(v, `${mode}.${k}`).not.toMatch(/terbukti/i);
    }
  });

  it("has at least one suggestion for each of the red and blue quadrants", () => {
    for (const q of ["red", "blue"] as const) expect(stringsFor("local").tips[q].length).toBeGreaterThanOrEqual(1);
  });
});
