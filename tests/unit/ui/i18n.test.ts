import { describe, expect, it } from "vitest";
import { EMOTION_DEFS, STRINGS, stringsFor, tpl, word, type Lang } from "../../../src/i18n";
import { EMOTIONS } from "../../../src/moods";

const LANGS: Lang[] = ["en", "id"];

/** All leaf strings of a (nested) strings object, with a dotted path. */
function leaves(v: unknown, path = ""): [string, string][] {
  if (typeof v === "string") return [[path, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => leaves(x, `${path}[${i}]`));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => leaves(x, path ? `${path}.${k}` : k));
  return [];
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("catalogue completeness", () => {
  for (const mode of ["local", "account"] as const) {
    it(`EN and ID have the same keys and placeholders (${mode} mode)`, () => {
      const en = new Map(leaves(stringsFor("en", mode)));
      const id = new Map(leaves(stringsFor("id", mode)));
      expect([...id.keys()].sort()).toEqual([...en.keys()].sort());
      for (const [k, v] of en) {
        expect(v.trim(), `en ${k}`).not.toBe("");
        expect(id.get(k)!.trim(), `id ${k}`).not.toBe("");
        expect(placeholders(id.get(k)!), `placeholders of ${k}`).toEqual(placeholders(v));
      }
    });
  }

  it("STRINGS[lang] is the local-mode catalogue (what the old code used)", () => {
    for (const l of LANGS) expect(STRINGS[l]).toEqual(stringsFor(l, "local"));
  });

  it("tpl fills named placeholders and leaves unknown ones alone", () => {
    expect(tpl("Hi {name}, {n} left {x}", { name: "Ada", n: 3 })).toBe("Hi Ada, 3 left {x}");
  });
});

describe("PR-10: text that depends on the mode", () => {
  const ONLY_HERE = /only on this device|hanya (disimpan )?di perangkat ini/i;

  for (const l of LANGS) {
    it(`${l}: account mode never claims data stays only on this device`, () => {
      for (const [k, v] of leaves(stringsFor(l, "account"))) expect(v, k).not.toMatch(ONLY_HERE);
    });
    it(`${l}: local mode still says so, so the two modes really differ`, () => {
      expect(leaves(stringsFor(l, "local")).some(([, v]) => ONLY_HERE.test(v))).toBe(true);
      expect(stringsFor(l, "local").dataHint).not.toBe(stringsFor(l, "account").dataHint);
      expect(stringsFor(l, "local").offline).not.toBe(stringsFor(l, "account").offline);
    });
  }
});

describe("round 1 wording (D17, D19)", () => {
  it("withdrawing consent says the account stays and reminders are turned off, not that they stay on", () => {
    expect(STRINGS.en.withdrawBody).toContain("Your account stays. Reminders are turned off until you agree again.");
    expect(STRINGS.id.withdrawBody).toContain("Akunmu tetap ada. Pengingat dimatikan sampai kamu setuju lagi.");
    expect(STRINGS.en.withdrawBody + STRINGS.id.withdrawBody).not.toMatch(/reminders stay on|pengingat tetap aktif/i);
  });

  // "quota" is one code for two causes (a full disk, or the server's entry and rate limits), so the text names both and promises nothing.
  it("the sync quota message covers a full device and a server limit, and says to free space or try later", () => {
    expect(STRINGS.en.syncErr.quota).toMatch(/device is out of space/i);
    expect(STRINGS.en.syncErr.quota).toMatch(/limit/i);
    expect(STRINGS.en.syncErr.quota).toMatch(/later/i);
    expect(STRINGS.id.syncErr.quota).toMatch(/ruang di perangkat/i);
    expect(STRINGS.id.syncErr.quota).toMatch(/batas/i);
    expect(STRINGS.id.syncErr.quota).toMatch(/nanti/i);
    for (const q of [STRINGS.en.syncErr.quota, STRINGS.id.syncErr.quota]) expect(q).not.toMatch(/will be fixed|otomatis|automatic/i);
  });

  // Activities and reminder times belong to one account (D18); no text may say they follow the person to another account.
  it("the data-on-this-device dialogs say activities and reminder times are not carried across accounts", () => {
    expect(STRINGS.en.uploadBody).toMatch(/activities and reminder times/);
    expect(STRINGS.en.foreignBody).toMatch(/activities and reminder times are not carried over/);
    expect(STRINGS.en.discardBody).toMatch(/activities and reminder times are removed too/); // mirrors uploadBody
    expect(STRINGS.id.discardBody).toMatch(/aktivitas dan jam pengingat di perangkat ini ikut dibuang/i);
    expect(STRINGS.id.uploadBody).toMatch(/aktivitas dan jam pengingat/);
    expect(STRINGS.id.foreignBody).toMatch(/aktivitas serta jam pengingat akun itu tidak ikut terbawa/);
    for (const s of [STRINGS.en, STRINGS.id]) expect(Object.values(s).filter((v): v is string => typeof v === "string").join(" ")).not.toMatch(/on all your accounts|di semua akun/i);
  });
});

describe("PR-42: no medical claims in UI copy", () => {
  it("only the disclaimer mentions diagnosis, therapy, depression or screening", () => {
    const risky = /diagnos|depress|therap|screening|skrining|terapi|depresi/i;
    for (const l of LANGS) for (const mode of ["local", "account"] as const) {
      for (const [k, v] of leaves(stringsFor(l, mode))) if (k !== "about") expect(v, `${l}.${k}`).not.toMatch(risky);
    }
  });
});

describe("emotion definitions (P1 #3)", () => {
  const all = Object.values(EMOTIONS).flat();

  it("has 40 emotion words", () => expect(all).toHaveLength(40));

  it("every word has a definition in English and Indonesian", () => {
    for (const w of all) for (const l of LANGS) {
      expect(EMOTION_DEFS[l][w]?.trim(), `${l}: ${w}`).toBeTruthy();
    }
  });

  it("Indonesian definitions are written, not copied from English", () => {
    for (const w of all) expect(EMOTION_DEFS.id[w]).not.toBe(EMOTION_DEFS.en[w]);
  });

  it("has no definitions for words that are not emotions", () => {
    for (const l of LANGS) expect(Object.keys(EMOTION_DEFS[l]).sort()).toEqual([...all].sort());
  });

  it("words still translate, custom words pass through", () => {
    expect(word("id", "calm")).toBe("tenang");
    expect(word("en", "calm")).toBe("calm");
    expect(word("id", "my own word")).toBe("my own word");
  });
});

describe("strategy suggestions (P1 #2)", () => {
  it("never claim proof: no 'proven' / 'terbukti' anywhere in the UI text", () => {
    for (const l of LANGS) for (const mode of ["local", "account"] as const) {
      for (const [k, v] of leaves(stringsFor(l, mode))) expect(v, `${l}.${k}`).not.toMatch(/proven|terbukti/i);
    }
  });

  it("has at least one suggestion for each of the red and blue quadrants, in both languages", () => {
    for (const l of LANGS) for (const q of ["red", "blue"] as const) {
      expect(stringsFor(l, "local").tips[q].length).toBeGreaterThanOrEqual(1);
    }
  });
});
