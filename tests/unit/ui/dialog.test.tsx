import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog, Dialog } from "../../../src/views/Dialog";

function Opener(props: { confirmWord?: string; onConfirm?: () => void | Promise<void>; error?: string | null; danger?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <ConfirmDialog open={open} title="Delete it?" body="This cannot be undone." confirmLabel="Delete" cancelLabel="Keep"
        typeLabel="Type DELETE to confirm" danger={props.danger} confirmWord={props.confirmWord} error={props.error}
        onConfirm={async () => { await props.onConfirm?.(); setOpen(false); }} onClose={() => setOpen(false)} />
    </>
  );
}

describe("Dialog", () => {
  it("is a modal dialog named by its title and described by its body", async () => {
    render(<Opener />);
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    const d = screen.getByRole("dialog", { name: "Delete it?" });
    expect(d).toHaveAttribute("aria-modal", "true");
    expect(d).toHaveAccessibleDescription("This cannot be undone.");
  });

  it("uses role alertdialog when asked", () => {
    render(<Dialog open title="Careful" role="alertdialog" onClose={() => {}}><button>ok</button></Dialog>);
    expect(screen.getByRole("alertdialog", { name: "Careful" })).toBeInTheDocument();
  });

  it("renders nothing while closed", () => {
    render(<Dialog open={false} title="Hidden" onClose={() => {}}>x</Dialog>);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("moves focus inside on open and back to the opener on close", async () => {
    const user = userEvent.setup();
    render(<Opener />);
    const opener = screen.getByRole("button", { name: "open" });
    await user.click(opener);
    expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("Escape closes it", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Dialog open title="T" onClose={onClose}><button>one</button></Dialog>);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("traps Tab and Shift+Tab inside the dialog", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button>outside</button>
        <Dialog open title="T" onClose={() => {}}><button>first</button><button>last</button></Dialog>
      </>,
    );
    const first = screen.getByRole("button", { name: "first" }), last = screen.getByRole("button", { name: "last" });
    first.focus();
    await user.tab(); expect(last).toHaveFocus();
    await user.tab(); expect(first).toHaveFocus(); // wraps, never reaches "outside"
    await user.tab({ shift: true }); expect(last).toHaveFocus();
  });

  it("makes the page behind it inert while open and restores it after", () => {
    const { rerender } = render(<><main data-testid="page">page</main><Dialog open title="T" onClose={() => {}}>x</Dialog></>);
    expect(document.body.querySelector("[inert]")).not.toBeNull();
    rerender(<><main data-testid="page">page</main><Dialog open={false} title="T" onClose={() => {}}>x</Dialog></>);
    expect(document.body.querySelector("[inert]")).toBeNull();
  });

  it("only the topmost of two stacked dialogs closes on Escape", async () => {
    const user = userEvent.setup();
    const a = vi.fn(), b = vi.fn();
    render(<><Dialog open title="A" onClose={a}>a</Dialog><Dialog open title="B" onClose={b}>b</Dialog></>);
    await user.keyboard("{Escape}");
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
  });
});

describe("ConfirmDialog", () => {
  it("runs onConfirm from the confirm button and the cancel button just closes", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Opener onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "open" }));
    await user.click(screen.getByRole("button", { name: "Keep" }));
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "open" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("a rejection from onConfirm does not escape, and the buttons come back so the person can retry", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error("failed")).mockResolvedValueOnce(undefined);
    render(<Opener onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "open" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("button", { name: "Delete" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Keep" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it("with a confirm word, the confirm button stays disabled until it is typed (any case)", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Opener confirmWord="DELETE" onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "open" }));
    const confirm = screen.getByRole("button", { name: "Delete" });
    expect(confirm).toBeDisabled();
    const box = screen.getByRole("textbox", { name: "Type DELETE to confirm" });
    await user.type(box, "delet");
    expect(confirm).toBeDisabled();
    await user.type(box, "e");
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalled();
  });

  it("disables both buttons while onConfirm is running, and shows an error passed in", async () => {
    const user = userEvent.setup();
    let release!: () => void;
    render(<Opener onConfirm={() => new Promise<void>((r) => { release = r; })} error="Nope" />);
    await user.click(screen.getByRole("button", { name: "open" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Keep" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Nope");
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
