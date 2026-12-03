// How each screen is laid out on a wide window, read straight from src/styles.css (jsdom has no layout; the real render is checked in a browser).
// What they protect: mobile and print never get a column rule, one DOM order is kept (columns are CSS grid, not reordering), and a sticky
// element is always opaque and always cleared by scroll-padding, so a focused control is not hidden under it (WCAG 2.4.11).
import { describe, expect, it } from "vitest";
import { css, mediaBlocks, rule, topLevel } from "./cssBlocks";

const blocks = mediaBlocks(css);
const at = (query: string) => blocks.find((b) => b.query === query)!;
const tablet = at("screen and (min-width: 768px)");
const desktop = at("screen and (min-width: 1024px)");
const desktopTall = at("screen and (min-width: 1024px) and (min-height: 720px)");
const wide = at("screen and (min-width: 1280px)");
const wideTall = at("screen and (min-width: 1280px) and (min-height: 640px)");
const plain = topLevel(css);
const px = (declarations: string, property: string) => Number(new RegExp(`${property}:\\s*(\\d+)px`).exec(declarations)![1]);

describe("the layout blocks exist and are for screens only", () => {
  it("has a block for 768, 1024, 1024 on a tall window, 1280, and 1280 on a tall window", () => {
    for (const b of [tablet, desktop, desktopTall, wide, wideTall]) expect(b).toBeDefined();
  });

  it("never writes a height query on its own: every min-height sits behind `screen and (min-width: …)`", () => {
    const heights = blocks.map((b) => b.query).filter((q) => /min-height/.test(q));
    expect(heights.length).toBeGreaterThan(0);
    for (const q of heights) expect(q).toMatch(/^screen and \(min-width: \d+px\) and \(min-height: \d+px\)$/);
  });

  it("keeps the column wrappers invisible below the wide breakpoint: display: contents, nothing else", () => {
    expect(rule(plain, ".col, .summary-layout")?.replace(/\s+/g, "")).toBe("display:contents;");
    expect(plain).not.toMatch(/\.col\b[^{]*\{[^}]*(flex|grid|gap|padding|position)/);
    expect(plain).not.toMatch(/\.summary-layout\b[^{]*\{[^}]*(flex|grid|gap|padding|position)/);
  });

  it("puts none of the column rules in the unconditional part, which is also what print and phones get", () => {
    expect(plain).not.toMatch(/grid-template-columns:[^;}]*(?:[57]fr|300px)/);
    const withoutTheInvisibleRule = plain.replace(/\.col, \.summary-layout\s*\{[^}]*\}/, "");
    expect(withoutTheInvisibleRule).not.toMatch(/\.(?:col|summary-layout)\b/);
  });
});

describe("Today", () => {
  it("is one column below 1280 and two (7fr check-in, 5fr list) from 1280", () => {
    expect(tablet.body + desktop.body).not.toMatch(/data-screen="today"/);
    expect(rule(wide.body, 'main[data-screen="today"]')).toMatch(/grid-template-columns:\s*minmax\(0,\s*7fr\)\s*minmax\(0,\s*5fr\)/);
  });

  it("lets the heading and the support card span both columns, and does not stretch the cards to the tallest one", () => {
    expect(wide.body).toMatch(/main\[data-screen="today"\] > \.head, main\[data-screen="today"\] > \.support\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
    expect(rule(wide.body, 'main[data-screen="today"] > .card')).toMatch(/align-self:\s*start/);
  });

  it("lets the list follow the scroll while a check-in is open, capped to the window so none of it is out of reach", () => {
    const r = rule(wide.body, 'main[data-screen="today"]:has(.checkin .details) > .card:last-child')!;
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/top:\s*24px/);
    expect(r).toMatch(/max-height:\s*calc\(100dvh\s*-\s*48px\)/);
    expect(r).toMatch(/overflow-y:\s*auto/);
    // A scrolling area nobody can see scrolls is a trap: the bar is drawn, thin, in a colour of the palette.
    expect(r).toMatch(/scrollbar-width:\s*thin/);
    expect(r).toMatch(/scrollbar-color:\s*var\(--field\)\s+transparent/);
    // Systems that hide scrollbars until you scroll show nothing at rest, so the edges carry the cue: `local` layers cover the shadows at the ends.
    expect((r.match(/no-repeat local/g) ?? []).length).toBe(2);
    expect((r.match(/no-repeat scroll/g) ?? []).length).toBe(2);
    expect(r).toMatch(/var\(--surface\);\s*$/);
    // Only while the details are open, and only in two columns: closed, the list is as tall as it is.
    expect(rule(wide.body, 'main[data-screen="today"] > .card')).not.toMatch(/sticky/);
  });

  it("keeps Save in reach from 1024px: sticky to the bottom of the check-in, opaque, with a hairline above it", () => {
    const r = rule(desktop.body, ".checkin .details > .actions")!;
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/bottom:\s*0/);
    expect(r).toMatch(/background:\s*var\(--surface\)/);
    expect(r).toMatch(/border-top:\s*1px solid var\(--line\)/);
    expect(r).not.toMatch(/transparent|backdrop-filter|blur|box-shadow|rgba?\(/);
  });

  it("is cleared by scroll-padding: the sticky bar (12px + a 44px button + 12px) is shorter than the bottom padding", () => {
    const bar = 12 + 44 + 12;
    expect(rule(desktop.body, ".checkin .details > .actions")).toMatch(/padding-block:\s*12px/);
    expect(px(rule(desktop.body, "html")!, "scroll-padding-bottom")).toBeGreaterThanOrEqual(bar);
  });
});

describe("History", () => {
  it("is two equal columns from 1024 and 5fr calendar, 7fr list from 1280", () => {
    expect(rule(desktop.body, 'main[data-screen="history"]')).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(rule(wide.body, 'main[data-screen="history"]')).toMatch(/grid-template-columns:\s*minmax\(0,\s*5fr\)\s*minmax\(0,\s*7fr\)/);
  });

  it("spans the heading and does not stretch either card", () => {
    expect(rule(desktop.body, 'main[data-screen="history"] > .head')).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(rule(desktop.body, 'main[data-screen="history"] > .card')).toMatch(/align-self:\s*start/);
  });

  it("makes the calendar sticky only when the window is tall enough to show it whole", () => {
    expect(desktop.body).not.toMatch(/cal-title/);
    const r = rule(desktopTall.body, 'main[data-screen="history"] > section[aria-labelledby="cal-title"]')!;
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/top:\s*24px/);
    expect(Number(/min-height:\s*(\d+)px/.exec(desktopTall.query)![1])).toBeGreaterThanOrEqual(720);
  });

  it("makes calendar days 56px tall from 768px, where the column is wider than a phone", () => {
    expect(px(rule(tablet.body, ".cal-day")!, "min-height")).toBe(56);
  });
});

describe("Insights", () => {
  it("is two equal columns from 768px, with the heading and the stat strip across both", () => {
    expect(rule(tablet.body, 'main[data-screen="insights"]')).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(tablet.body).toMatch(/main\[data-screen="insights"\] > \.head, main\[data-screen="insights"\] > \.stat-strip\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });

  it("does not stretch a card to its neighbour, so an opened value table lengthens only its own card", () => {
    expect(rule(tablet.body, 'main[data-screen="insights"] > .card')).toMatch(/align-self:\s*start/);
  });

  it("lets the empty state's single message card span both columns", () => {
    expect(tablet.body).toMatch(/main\[data-screen="insights"\] > \.card:nth-child\(2\):last-child\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });
});

describe("Insights columns are two stacks, not rows", () => {
  it("turns each wrapper into a flex column from 768px, so a tall card in one stack never opens a gap in the other", () => {
    const col = rule(tablet.body, 'main[data-screen="insights"] > .col')!;
    expect(col).toMatch(/display:\s*flex/);
    expect(col).toMatch(/flex-direction:\s*column/);
    expect(col).toMatch(/min-width:\s*0/);
    expect(col).toMatch(/gap:\s*14px/);
  });

  it("keeps the wrapper rule out of phones and print: below 768px a column is still display: contents", () => {
    expect(plain).not.toMatch(/insights[^{]*\.col/);
    expect(rule(plain, ".col, .summary-layout")?.replace(/\s+/g, "")).toBe("display:contents;");
  });
});

describe("Settings", () => {
  it("is two equal columns from 1280, each column a stack of cards", () => {
    expect(rule(wide.body, 'main[data-screen="settings"]')).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    const col = rule(wide.body, ".col")!;
    expect(col).toMatch(/display:\s*flex/);
    expect(col).toMatch(/flex-direction:\s*column/);
    expect(col).toMatch(/min-width:\s*0/);
  });

  it("puts the heading and the two footnotes across both columns", () => {
    expect(wide.body).toMatch(/main\[data-screen="settings"\] > \.head, main\[data-screen="settings"\] > \.about\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });
});

describe("Summary", () => {
  it("is a 300px column of controls and a sheet of at most 760px, centred, from 1280", () => {
    const r = rule(wide.body, ".summary-layout")!;
    expect(r).toMatch(/grid-template-columns:\s*300px\s+minmax\(0,\s*760px\)/);
    expect(r).toMatch(/justify-content:\s*center/);
    expect(r).toMatch(/align-items:\s*start/);
  });

  it("sticks the controls only when the window is at least 640px tall", () => {
    const r = rule(wideTall.body, ".summary-layout > .no-print")!;
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/top:\s*24px/);
    expect(Number(/min-height:\s*(\d+)px/.exec(wideTall.query)![1])).toBeGreaterThanOrEqual(640);
  });

  it("lets the heading row wrap in the narrow column, so Back and Print do not overflow it", () => {
    expect(rule(wide.body, ".summary-layout .head")).toMatch(/flex-wrap:\s*wrap/);
  });

  it("leaves the printed sheet alone: no summary rule outside a screen query, and print still hides the controls", () => {
    expect(plain).not.toMatch(/summary-layout[^{]*\{[^}]*(width|grid|margin|padding)/);
    expect(at("print").body).toMatch(/\.no-print[^{]*\{[^}]*display:\s*none/);
  });
});

describe("Consent", () => {
  it("is one card of at most 680px, centred, from 768px, with the five rows as label and text side by side", () => {
    const r = rule(tablet.body, 'main[data-screen="consent"] .consent')!;
    expect(r).toMatch(/max-width:\s*680px/);
    expect(r).toMatch(/margin-inline:\s*auto/);
    expect(tablet.body).toMatch(/\.consent-list > div\s*\{[^}]*grid-template-columns:\s*10rem\s+minmax\(0,\s*1fr\)/);
  });

  it("keeps the two checkboxes apart from 768px (they touched: a one-line label is only as tall as its 24px box), and leaves phones as they are", () => {
    expect(px(rule(tablet.body, ".consent .check + .check")!, "margin-top")).toBeGreaterThanOrEqual(6);
    expect(plain).not.toMatch(/\.check \+ \.check/);
  });
});

describe("the wide pages", () => {
  it("lifts the page to 1280px for the five two-column screens only, not for Privacy or Consent, which stay reading columns", () => {
    const r = /((?:main\[data-screen="[a-z]+"\],?\s*)+)\{[^}]*max-width:\s*1280px/.exec(wide.body)!;
    const screens = [...r[1].matchAll(/data-screen="([a-z]+)"/g)].map((m) => m[1]).sort();
    expect(screens).toEqual(["history", "insights", "settings", "summary", "today"]);
  });
});

describe("the confirmation dialog", () => {
  // ConfirmBody wraps its content in a <form>, so the dialog's own `gap` stops at the form: the typing box and the buttons touched (0px).
  it("spaces the form's children like the dialog's own, at every width", () => {
    const r = rule(plain, ".dialog form")!;
    expect(r).toMatch(/display:\s*flex/);
    expect(r).toMatch(/flex-direction:\s*column/);
    expect(px(r, "gap")).toBe(px(rule(plain, ".dialog")!, "gap"));
  });
});

describe("the Summary checkbox", () => {
  it("keeps its hint a hair under the label instead of pulling it up into it", () => {
    expect(rule(plain, ".check .hint")).toMatch(/margin:\s*2px 0 0/);
  });
});

describe("headings and buttons in .head", () => {
  it("line up with the card edge from 768px (a 4px inset showed on filled buttons), and leave phones as they are", () => {
    expect(tablet.body).toMatch(/main\[data-screen\] > \.head,\s*\.summary-layout \.head\s*\{[^}]*padding-inline:\s*0/);
    expect(rule(plain, ".head")).toMatch(/padding:\s*8px 4px 4px/);
  });
});

describe("Insights, short column", () => {
  it("lets the last card of the first stack grow to the second one's height from 768px, and not on phones", () => {
    expect(tablet.body).toMatch(/main\[data-screen="insights"\] > \.col:first-of-type > \.card:last-child\s*\{[^}]*flex:\s*1/);
    expect(plain).not.toMatch(/\.col:first-of-type/);
  });

  it("lets the weekday bars use that height (the track keeps its 110px as a minimum), so the card is not left with an empty bottom", () => {
    const track = rule(tablet.body, 'main[data-screen="insights"] > .col:first-of-type > .card:last-child .bar-track')!;
    expect(track).toMatch(/height:\s*auto/);
    expect(track).toMatch(/flex:\s*1/);
    expect(px(track, "min-height")).toBe(px(rule(plain, ".bar-track")!, "height"));
  });
});

describe("Insights, weekday values", () => {
  it("hides the value on phones in the base rule and shows it from 768px, so the phone render does not move", () => {
    expect(rule(plain, ".bar-val")).toMatch(/display:\s*none/);
    expect(rule(tablet.body, ".bar-val")).toMatch(/display:\s*block/);
  });

  it("is 12px in a colour that reads 4.5:1 on the card in both themes, and keeps its line when empty so the bars still end on one line", () => {
    const r = rule(plain, ".bar-val")!;
    expect(px(r, "font-size")).toBe(12);
    expect(r).toMatch(/color:\s*var\(--ink-2\)/);
    expect(r).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(px(rule(tablet.body, ".bar-val")!, "height")).toBeGreaterThanOrEqual(16);
  });
});

describe("Summary, controls column", () => {
  it("starts the controls on the sheet's top edge from 1280px (the heading's 8px top padding is the only thing that pushed Back down)", () => {
    expect(rule(wide.body, ".summary-layout .head")).toMatch(/padding-top:\s*0/);
    expect(plain).not.toMatch(/\.summary-layout \.head[^{]*\{[^}]*padding-top/);
  });


  it("gives Back and Print the full width of the column, one per line, from 1280px only", () => {
    expect(rule(wide.body, ".summary-layout .head .btn")).toMatch(/flex:\s*1\s+1\s+100%/);
    expect(plain).not.toMatch(/\.summary-layout \.head \.btn/);
  });
});

describe("the check-in list on a wide window", () => {
  it("gives a long note the width under the words and the buttons from 1280px, without a new DOM order", () => {
    const r = rule(wide.body, ".entry")!;
    expect(r).toMatch(/display:\s*grid/);
    expect(r).toMatch(/gap:\s*0 12px/); // the row gap of the flex row (12px) would push the words down
    expect(wide.body).toMatch(/\.entry-body\s*\{[^}]*display:\s*contents/);
    expect(rule(wide.body, ".entry-note")).toMatch(/grid-column:\s*2\s*\/\s*-1/);
    expect(plain).not.toMatch(/\.entry\s*\{[^}]*display:\s*grid/);
  });
});

