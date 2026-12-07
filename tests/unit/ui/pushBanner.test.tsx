// The in-app notification banner: what the service worker's offer gets as an answer, the timer and what pauses it,
// dismissing it (close, Escape, swipe), opening the check-in, focus that never moves on its own, and the status message (4.1.3).
import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BANNER_MS } from "../../../src/lib/notify";
import PushBanner from "../../../src/views/PushBanner";
import { renderWithStore, t } from "./render";

const ORIGIN = location.origin;
const message = (over: Record<string, unknown> = {}) => ({
  type: "rasa:push", v: 1, title: "Lagi merasa apa?", body: "Luangkan sepuluh detik untuk check-in.", url: `${ORIGIN}/?checkin=1`, tag: "checkin", sentAt: Date.now(), ...over,
});

let worker: EventTarget;
/** Sends a message the way the service worker does, with a reply port. Returns what the page answered. */
function push(data: unknown = message()) {
  const port = { postMessage: vi.fn() };
  act(() => { worker.dispatchEvent(Object.assign(new Event("message"), { data, ports: [port] })); });
  return port.postMessage;
}
const card = () => screen.queryByRole("region", { name: t.pushBannerLabel });
const openButton = () => screen.getByRole("button", { name: /^Rasa/ });
const live = () => document.querySelector("p[role=status]")!;
/** Lets the dismiss timer, and the 0.2s it takes to leave, run out. */
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

function setup(props: { enabled?: boolean } = {}) {
  const onOpen = vi.fn(), onFocusLost = vi.fn();
  const view = renderWithStore(
    <>
      <button>Sebelumnya</button>
      <PushBanner enabled={props.enabled ?? true} onOpen={onOpen} onFocusLost={onFocusLost} />
    </>,
  );
  return { onOpen, onFocusLost, ...view };
}

beforeEach(() => {
  vi.useFakeTimers();
  worker = new EventTarget();
  Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(document, "visibilityState");
  document.querySelectorAll(".dialog-root").forEach((el) => el.remove());
});

describe("showing a reminder", () => {
  it("shows the app, 'sekarang', the title and body, answers shown: true, and says it in the status region", () => {
    setup();
    expect(live()).toHaveTextContent(/^$/);
    const reply = push();
    expect(reply).toHaveBeenCalledWith({ shown: true });
    const region = card()!;
    expect(region).toHaveTextContent("Rasa");
    expect(region).toHaveTextContent(t.pushBannerNow);
    expect(region).toHaveTextContent("Lagi merasa apa?");
    expect(region).toHaveTextContent("Luangkan sepuluh detik untuk check-in.");
    expect(live()).toHaveTextContent("Notifikasi dari Rasa: Lagi merasa apa? Luangkan sepuluh detik untuk check-in.");
    // The card is not itself live: only the status region speaks.
    expect(region).not.toHaveAttribute("aria-live");
    expect(region.closest("[role=status]")).toBeNull();
  });

  it("names its two buttons: the open button starts with the visible text and ends with what it does; the close button", () => {
    setup();
    push();
    expect(openButton()).toHaveAccessibleName("Rasa sekarang Lagi merasa apa? Luangkan sepuluh detik untuk check-in. Buka check-in.");
    expect(screen.getByRole("button", { name: t.pushBannerClose })).toBeInTheDocument();
  });

  it("shows the clock time for a reminder that was sent more than a minute ago", () => {
    setup();
    push(message({ sentAt: new Date(2026, 11, 7, 8, 0).getTime() }));
    expect(card()!.querySelector("time")).toHaveTextContent("08.00");
  });

  it("never takes focus", () => {
    setup();
    const before = screen.getByRole("button", { name: "Sebelumnya" });
    act(() => before.focus());
    push();
    expect(before).toHaveFocus();
  });

  it("answers shown: false and shows nothing while it is not allowed (loading, sign-in, consent, Help)", () => {
    setup({ enabled: false });
    expect(push()).toHaveBeenCalledWith({ shown: false });
    expect(card()).toBeNull();
    expect(live()).toHaveTextContent(/^$/);
  });

  it("answers shown: false while a dialog is open, and goes at once when one opens", async () => {
    setup();
    const dialog = Object.assign(document.createElement("div"), { className: "dialog-root" });
    act(() => { document.body.append(dialog); });
    expect(push()).toHaveBeenCalledWith({ shown: false });
    act(() => { dialog.remove(); });
    expect(push()).toHaveBeenCalledWith({ shown: true });
    // A dialog is added at the end of the body (a portal); the banner watches for it.
    await act(async () => { document.body.append(Object.assign(document.createElement("div"), { className: "dialog-root" })); });
    expect(card()).toBeNull();
  });

  it("goes at once when it stops being allowed (Help opened)", () => {
    function Host() {
      const [helpOpen, setHelpOpen] = useState(false);
      return (
        <>
          <button onClick={() => setHelpOpen(true)}>Bantuan</button>
          <PushBanner enabled={!helpOpen} onOpen={vi.fn()} onFocusLost={vi.fn()} />
        </>
      );
    }
    renderWithStore(<Host />);
    push();
    expect(card()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Bantuan" }));
    expect(card()).toBeNull();
  });

  it("answers shown: false for a hidden tab", () => {
    setup();
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    expect(push()).toHaveBeenCalledWith({ shown: false });
    expect(card()).toBeNull();
  });

  it.each([
    ["another version", message({ v: 2 })],
    ["no title", message({ title: "" })],
    ["an unknown tag", message({ tag: "mood" })],
  ])("answers shown: false to a message with %s, and shows nothing", (_name, data) => {
    setup();
    expect(push(data)).toHaveBeenCalledWith({ shown: false });
    expect(card()).toBeNull();
  });

  it("says a second reminder with the same text again: the status region is emptied, then the text comes back", () => {
    setup();
    push();
    const text = live().textContent;
    expect(text).toContain("Lagi merasa apa?");
    wait(1000);
    push();
    expect(live()).toHaveTextContent(/^$/);
    wait(100);
    expect(live()).toHaveTextContent(text!);
    // Different text is said at once, without the pause.
    push(message({ body: "Check-in singkat membantumu melihat pola nanti." }));
    expect(live()).toHaveTextContent("Check-in singkat membantumu melihat pola nanti.");
  });

  it("answers shown: false and shows nothing when the message comes after the worker stopped waiting (respondBy)", () => {
    setup();
    expect(push(message({ respondBy: Date.now() - 1 }))).toHaveBeenCalledWith({ shown: false });
    expect(card()).toBeNull();
    expect(live()).toHaveTextContent(/^$/);
    expect(push(message({ respondBy: Date.now() + 850 }))).toHaveBeenCalledWith({ shown: true });
  });

  it("shows 'sekarang' for a send time a few minutes ahead (this device's clock is behind the server's)", () => {
    setup();
    push(message({ sentAt: Date.now() + 4 * 60_000 }));
    expect(card()!.querySelector("time")).toHaveTextContent(t.pushBannerNow);
    expect(Date.parse(card()!.querySelector("time")!.getAttribute("datetime")!)).toBeLessThanOrEqual(Date.now());
  });

  it("ignores other messages from the worker (a tapped notification's 'open') without answering", () => {
    setup();
    expect(push({ type: "open", url: `${ORIGIN}/?checkin=1` })).not.toHaveBeenCalled();
    expect(card()).toBeNull();
  });

  it("puts a second reminder in place of the first, says it, and starts the time again", () => {
    setup();
    push();
    wait(BANNER_MS - 1000);
    push(message({ body: "Check-in singkat membantumu melihat pola nanti." }));
    expect(screen.getAllByRole("region", { name: t.pushBannerLabel })).toHaveLength(1);
    expect(card()).toHaveTextContent("Check-in singkat membantumu melihat pola nanti.");
    expect(live()).toHaveTextContent("Check-in singkat membantumu melihat pola nanti.");
    wait(BANNER_MS - 1);
    expect(card()).not.toHaveClass("leaving");
    wait(1);
    expect(card()).toHaveClass("leaving");
  });
});

describe("the timer", () => {
  it(`leaves after ${BANNER_MS / 1000} s, fading or sliding out over 0.2 s, and clears the status text`, () => {
    setup();
    push();
    wait(BANNER_MS - 1);
    expect(card()).not.toHaveClass("leaving");
    wait(1);
    expect(card()).toHaveClass("leaving");
    wait(200);
    expect(card()).toBeNull();
    expect(live()).toHaveTextContent(/^$/);
  });

  it("pauses while the pointer is over it, and starts again from the full time when it leaves", () => {
    setup();
    push();
    fireEvent.pointerEnter(card()!);
    wait(BANNER_MS * 5);
    expect(card()).not.toHaveClass("leaving");
    fireEvent.pointerLeave(card()!);
    wait(BANNER_MS - 1);
    expect(card()).not.toHaveClass("leaving");
    wait(1);
    expect(card()).toHaveClass("leaving");
  });

  it("pauses while focus is inside, for as long as a keyboard user needs", () => {
    setup();
    push();
    act(() => openButton().focus());
    wait(BANNER_MS * 10);
    expect(card()).not.toHaveClass("leaving");
    act(() => screen.getByRole("button", { name: "Sebelumnya" }).focus());
    wait(BANNER_MS);
    expect(card()).toHaveClass("leaving");
  });

  it("pauses while it is being touched", () => {
    setup();
    push();
    fireEvent.pointerDown(openButton(), { pointerId: 1, clientY: 50, pointerType: "touch" });
    wait(BANNER_MS * 2);
    expect(card()).not.toHaveClass("leaving");
    fireEvent.pointerUp(openButton(), { pointerId: 1, clientY: 50, pointerType: "touch" });
    wait(BANNER_MS);
    expect(card()).toHaveClass("leaving");
  });

  it("a mouse press that is let go outside the card ends the pause (pointerup goes to the window, not the card)", () => {
    setup();
    push();
    fireEvent.pointerDown(openButton(), { pointerId: 1, clientY: 50, pointerType: "mouse", button: 0 });
    // Dragged sideways off the card and let go elsewhere: no capture, so the card never hears it.
    fireEvent.pointerUp(window, { pointerId: 1, clientY: 50, pointerType: "mouse" });
    wait(BANNER_MS - 1);
    expect(card()).not.toHaveClass("leaving");
    wait(1);
    expect(card()).toHaveClass("leaving");
  });

  it("a press that is cancelled anywhere ends the pause too, and another pointer letting go does not", () => {
    setup();
    push();
    fireEvent.pointerDown(openButton(), { pointerId: 2, clientY: 50, pointerType: "touch" });
    fireEvent.pointerUp(window, { pointerId: 9, pointerType: "touch" });
    wait(BANNER_MS * 2);
    expect(card()).not.toHaveClass("leaving");
    fireEvent.pointerCancel(window, { pointerId: 2, pointerType: "touch" });
    wait(BANNER_MS);
    expect(card()).toHaveClass("leaving");
  });

  it("stops listening on the window once it is gone", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = setup();
    push();
    fireEvent.pointerDown(openButton(), { pointerId: 3, clientY: 50, pointerType: "mouse", button: 0 });
    unmount();
    expect(remove.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(["pointerup", "pointercancel"]));
    remove.mockRestore();
  });

  it("pauses while the tab is hidden", () => {
    setup();
    push();
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    wait(BANNER_MS * 3);
    expect(card()).not.toHaveClass("leaving");
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    wait(BANNER_MS);
    expect(card()).toHaveClass("leaving");
  });
});

describe("closing and opening", () => {
  it("the close button dismisses it, and focus goes back to where it was before", () => {
    setup();
    const before = screen.getByRole("button", { name: "Sebelumnya" });
    act(() => before.focus());
    push();
    const close = screen.getByRole("button", { name: t.pushBannerClose });
    act(() => close.focus());
    fireEvent.click(close);
    expect(before).toHaveFocus();
    wait(200);
    expect(card()).toBeNull();
  });

  it("Escape inside dismisses it and returns focus; without the earlier element, focus goes to the screen heading", () => {
    const { onFocusLost } = setup();
    push();
    act(() => openButton().focus());
    fireEvent.keyDown(openButton(), { key: "Escape" });
    expect(card()).toHaveClass("leaving");
    expect(onFocusLost).toHaveBeenCalled();
  });

  it("a tap opens the check-in through the app's own open flow, and the banner goes at once", () => {
    const { onOpen } = setup();
    push();
    fireEvent.click(openButton());
    expect(onOpen).toHaveBeenCalledWith(`${ORIGIN}/?checkin=1`);
    expect(card()).toBeNull();
  });

  it("Enter on the open button does the same", () => {
    const { onOpen } = setup();
    push(message({ url: `${ORIGIN}/` }));
    act(() => openButton().focus());
    // A button's Enter is a click.
    fireEvent.click(openButton(), { detail: 0 });
    expect(onOpen).toHaveBeenCalledWith(`${ORIGIN}/`);
  });
});

describe("swipe up to dismiss (single-pointer alternative: the close button)", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return 100; } });
  });
  afterEach(() => { Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight"); });

  /** Drags from y=200 by `dy` over `ms` milliseconds, then lets go. */
  function swipe(dy: number, ms: number) {
    const el = openButton();
    fireEvent.pointerDown(el, { pointerId: 7, clientY: 200, pointerType: "touch" });
    wait(ms / 2);
    fireEvent.pointerMove(el, { pointerId: 7, clientY: 200 + dy / 2, pointerType: "touch" });
    wait(ms / 2);
    fireEvent.pointerMove(el, { pointerId: 7, clientY: 200 + dy, pointerType: "touch" });
    fireEvent.pointerUp(el, { pointerId: 7, clientY: 200 + dy, pointerType: "touch" });
  }

  it("follows the finger up and dismisses past 40% of its height", () => {
    setup();
    push();
    swipe(-60, 1000);
    expect(card()).toHaveClass("leaving");
  });

  it("snaps back from a short, slow drag", () => {
    setup();
    push();
    swipe(-20, 1000);
    expect(card()).not.toHaveClass("leaving");
    expect(card()!.style.getPropertyValue("--pb-dy")).toBe("0px");
  });

  it("dismisses a short, fast flick", () => {
    setup();
    push();
    swipe(-30, 40);
    expect(card()).toHaveClass("leaving");
  });

  it("a reminder that arrives while a swiped one is leaving rests in place, not at the swipe's offset", () => {
    setup();
    push();
    swipe(-70, 1000);
    expect(card()).toHaveClass("leaving");
    expect(card()!.style.getPropertyValue("--pb-dy")).toBe("-70px");
    wait(100);
    push();
    expect(card()).not.toHaveClass("leaving");
    expect(card()!.style.getPropertyValue("--pb-dy")).toBe("");
  });

  it("a drag downward only gives a little", () => {
    setup();
    push();
    const el = openButton();
    fireEvent.pointerDown(el, { pointerId: 3, clientY: 100, pointerType: "touch" });
    fireEvent.pointerMove(el, { pointerId: 3, clientY: 400, pointerType: "touch" });
    expect(card()!.style.getPropertyValue("--pb-dy")).toBe("12px");
    expect(card()).toHaveClass("dragging");
  });

  it("the click that ends a drag does not open the check-in", () => {
    const { onOpen } = setup();
    push();
    swipe(-20, 1000);
    fireEvent.click(openButton());
    expect(onOpen).not.toHaveBeenCalled();
    // A later Enter or tap still works.
    wait(0);
    fireEvent.click(openButton());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("a move under 8px is a tap and opens the check-in", () => {
    const { onOpen } = setup();
    push();
    const el = openButton();
    fireEvent.pointerDown(el, { pointerId: 4, clientY: 100, pointerType: "touch" });
    fireEvent.pointerMove(el, { pointerId: 4, clientY: 97, pointerType: "touch" });
    fireEvent.pointerUp(el, { pointerId: 4, clientY: 97, pointerType: "touch" });
    fireEvent.click(el);
    expect(onOpen).toHaveBeenCalled();
  });
});
