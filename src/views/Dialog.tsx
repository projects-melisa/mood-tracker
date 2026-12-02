import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open dialogs, oldest first. Only the last one reacts to Escape. */
const stack: symbol[] = [];

type DialogProps = {
  open: boolean;
  title: string;
  /** Short text that screen readers announce after the title. */
  description?: ReactNode;
  role?: "dialog" | "alertdialog";
  /** false while an action is running: Escape and a click outside do nothing. */
  dismissible?: boolean;
  onClose: () => void;
  children: ReactNode;
};

/**
 * Modal dialog: focus moves in, Tab stays inside, Escape closes, the page behind is inert,
 * and focus returns to whatever opened it. Elements with data-autofocus get focus first.
 */
export function Dialog({ open, title, description, role = "dialog", dismissible = true, onClose, children }: DialogProps) {
  const titleId = useId(), descId = useId();
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;

  useEffect(() => {
    if (!open) return;
    const me = Symbol("dialog");
    stack.push(me);
    const opener = document.activeElement as HTMLElement | null;

    const inerted = Array.from(document.body.children).filter((el) => el !== root.current && !el.classList.contains("dialog-root") && !el.hasAttribute("inert"));
    inerted.forEach((el) => el.setAttribute("inert", ""));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const first = box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? box.current?.querySelector<HTMLElement>(FOCUSABLE) ?? box.current;
    first?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && stack[stack.length - 1] === me && dismissibleRef.current) { e.preventDefault(); onCloseRef.current(); }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(me), 1);
      inerted.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  if (!open) return null;

  function trap(e: React.KeyboardEvent) {
    if (e.key !== "Tab" || !box.current) return;
    const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) { e.preventDefault(); return; }
    const firstEl = items[0], lastEl = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === firstEl || active === box.current)) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && active === lastEl) { e.preventDefault(); firstEl.focus(); }
    else if (!box.current.contains(active)) { e.preventDefault(); firstEl.focus(); }
  }

  return createPortal(
    <div className="dialog-root" ref={root}>
      <div className="dialog-backdrop" onClick={() => dismissible && onClose()} />
      <div ref={box} className="dialog" role={role} aria-modal="true" aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined} tabIndex={-1} onKeyDown={trap}>
        <h2 id={titleId} className="dialog-title">{title}</h2>
        {description && <div id={descId} className="dialog-body">{description}</div>}
        {children}
      </div>
    </div>,
    document.body,
  );
}

type ConfirmProps = {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  /** The user must type this (case-insensitive) before the confirm button works. */
  confirmWord?: string;
  /** Label of the typing box, e.g. "Type DELETE to confirm". */
  typeLabel?: string;
  error?: string | null;
  /** Extra controls between the text and the buttons, such as a checkbox. */
  children?: ReactNode;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
};

/** A confirmation step in the page itself, with an optional typed word, in place of the browser's built-in dialogs. */
export function ConfirmDialog({ open, title, body, confirmLabel, cancelLabel, danger, confirmWord, typeLabel, error, children, onConfirm, onClose }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function run() {
    setBusy(true);
    // The caller reports its own failure through the `error` prop; here a rejection only has to end the busy state.
    try { await onConfirm(); } catch { /* shown by the caller */ } finally { if (mounted.current) setBusy(false); }
  }

  return (
    <Dialog open={open} title={title} description={body} role={danger ? "alertdialog" : "dialog"} dismissible={!busy} onClose={onClose}>
      <ConfirmBody busy={busy} danger={danger} confirmWord={confirmWord} typeLabel={typeLabel} error={error}
        confirmLabel={confirmLabel} cancelLabel={cancelLabel} onClose={onClose} onRun={run}>
        {children}
      </ConfirmBody>
    </Dialog>
  );
}

function ConfirmBody(p: {
  busy: boolean; danger?: boolean; confirmWord?: string; typeLabel?: string; error?: string | null;
  confirmLabel: string; cancelLabel: string; children?: ReactNode; onClose: () => void; onRun: () => void;
}) {
  const [typed, setTyped] = useState("");
  const ok = !p.confirmWord || typed.trim().toLowerCase() === p.confirmWord.toLowerCase();
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok && !p.busy) p.onRun(); }}>
      {p.children}
      {p.confirmWord && (
        <label className="field">
          <span className="legend">{p.typeLabel}</span>
          <input type="text" value={typed} autoComplete="off" autoCapitalize="characters" spellCheck={false} data-autofocus
            onChange={(e) => setTyped(e.target.value)} />
        </label>
      )}
      {p.error && <p className="form-error" role="alert">{p.error}</p>}
      <div className="actions dialog-actions">
        <button type="button" className="btn ghost" disabled={p.busy} onClick={p.onClose} {...(!p.confirmWord && p.danger ? { "data-autofocus": true } : {})}>{p.cancelLabel}</button>
        <button type="submit" className={`btn ${p.danger ? "danger-solid" : "primary"}`} disabled={!ok || p.busy} {...(!p.confirmWord && !p.danger ? { "data-autofocus": true } : {})}>{p.confirmLabel}</button>
      </div>
    </form>
  );
}
