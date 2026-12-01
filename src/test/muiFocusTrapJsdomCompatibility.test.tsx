import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("MUI FocusTrap compatibility with jsdom focus fixup", () => {
  it("unmounts a dialog safely after jsdom restores focus to the document viewport", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "trigger";
    document.body.appendChild(trigger);
    trigger.focus();
    trigger.remove();

    const { unmount } = render(
      <Dialog open>
        <DialogContent>
          <button type="button">inside dialog</button>
        </DialogContent>
      </Dialog>
    );

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(() => unmount()).not.toThrow();
  });
  it("restores focus to a real previously focused button", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "trigger";
    document.body.appendChild(trigger);
    try {
      trigger.focus();
      const { unmount } = render(
        <Dialog open>
          <DialogContent>
            <button type="button">inside dialog</button>
          </DialogContent>
        </Dialog>
      );

      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(trigger).not.toHaveFocus();
      unmount();
      expect(trigger).toHaveFocus();
    } finally {
      trigger.remove();
    }
  });
});
