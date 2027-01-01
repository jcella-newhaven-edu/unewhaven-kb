import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Label, TextField } from "@heroui/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AutoGrowTextArea, { toSingleLine } from "@/app/admin/auto-grow-text-area";
import { axeViolations } from "./axe";

function TitleForm({ onSubmit, disabled = false, button = true }: { onSubmit: (form: FormData) => void; disabled?: boolean; button?: boolean }) {
  const [title, setTitle] = useState("Connect to the VPN");
  return (
    <form
      aria-label="Article"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter));
      }}
    >
      <TextField name="title" value={title} onChange={(value) => setTitle(toSingleLine(value))} isRequired>
        <Label>Title</Label>
        <AutoGrowTextArea singleLine maxLength={160} />
      </TextField>
      {button && <button type="submit" name="intent" value="working-draft" disabled={disabled}>Save draft</button>}
      <button type="submit" name="intent" value="publish">Publish</button>
    </form>
  );
}

describe("toSingleLine", () => {
  it("turns line breaks and the spaces around them into one space", () => {
    expect(toSingleLine("Connect\nto the\r\n  VPN \n\n off campus")).toBe("Connect to the VPN off campus");
    expect(toSingleLine("No breaks  here")).toBe("No breaks  here");
    expect(toSingleLine("a \n \n b")).toBe("a b");
  });

  it("turns tabs and other control characters into spaces, which the server refuses in a title", () => {
    expect(toSingleLine("VPN\tsetup")).toBe("VPN setup");
    expect(toSingleLine("A\tB\r\n")).toBe("A B ");
    expect(toSingleLine("Bell\u0007\u001b\u007fhere")).toBe("Bell here");
    expect(toSingleLine("Next\u0085line\u009f")).toBe("Next line ");
    expect(toSingleLine("Caf\u00e9 \u2014 Wi-Fi")).toBe("Caf\u00e9 \u2014 Wi-Fi");
  });
});

describe("AutoGrowTextArea", () => {
  it("keeps the field's name, label, length limit and required state", async () => {
    const { container } = render(<TitleForm onSubmit={() => {}} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
    expect(title.tagName).toBe("TEXTAREA");
    expect(title.name).toBe("title");
    expect(title.maxLength).toBe(160);
    expect(title.required || title.getAttribute("aria-required") === "true").toBe(true);
    expect(title.rows).toBe(1);
    expect(title.className).toContain("field-sizing-content");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("submits with the first submit button on Enter, as an input does, without adding a line", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<TitleForm onSubmit={onSubmit} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });

    await user.type(title, " off campus{Enter}");
    expect(title.value).toBe("Connect to the VPN off campus");
    expect(onSubmit).toHaveBeenCalledOnce();
    const form: FormData = onSubmit.mock.calls[0][0];
    expect(form.get("title")).toBe("Connect to the VPN off campus");
    expect(form.get("intent")).toBe("working-draft");
  });

  it("does nothing on Enter when the first submit button is disabled, as an input does", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<TitleForm onSubmit={onSubmit} disabled />);
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ }).value).toBe("Connect to the VPN");
  });

  it("ignores an Enter that ends an IME composition; Shift+Enter submits like Enter", async () => {
    const onSubmit = vi.fn();
    render(<TitleForm onSubmit={onSubmit} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
    fireEvent.keyDown(title, { key: "Enter", isComposing: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(title, { key: "Enter", shiftKey: true });
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(title.value).toBe("Connect to the VPN");
  });

  it("pastes line breaks as spaces at the caret", async () => {
    const user = userEvent.setup();
    render(<TitleForm onSubmit={() => {}} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
    await user.click(title);
    title.setSelectionRange(15, 15);
    await user.paste("campus\r\n ");
    expect(title.value).toBe("Connect to the campus VPN");
  });

  it("pastes tabs, as between two spreadsheet cells, as spaces", async () => {
    const user = userEvent.setup();
    render(<TitleForm onSubmit={() => {}} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
    await user.clear(title);
    await user.paste("VPN\tsetup");
    expect(title.value).toBe("VPN setup");
  });

  it("pastes C1 control characters, which the server refuses in a title, as spaces at the caret", async () => {
    const user = userEvent.setup();
    render(<TitleForm onSubmit={() => {}} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
    await user.clear(title);
    await user.paste("VPN\u0085setup");
    expect(title.value).toBe("VPN setup");
    // Cleaned by the paste itself, not later by the change, so the caret stays after the pasted text.
    const paste = createEvent.paste(title, { clipboardData: { getData: () => "Wi\u0085Fi" } });
    fireEvent(title, paste);
    expect(paste.defaultPrevented).toBe(true);
  });

  it("turns line breaks in text dropped or set another way into spaces", () => {
    render(<TitleForm onSubmit={() => {}} />);
    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Connect\nto the VPN" } });
    expect(title.value).toBe("Connect to the VPN");
  });

  describe("without CSS field-sizing", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("fits its height when the value changes, not on every render", () => {
      vi.stubGlobal("CSS", { supports: () => false });
      const scrollHeight = vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(48);
      const { rerender } = render(<TitleForm onSubmit={() => {}} />);
      const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Title/ });
      expect(scrollHeight).toHaveBeenCalledOnce();
      expect(title.style.height).toBe("48px");

      // A parent re-rendering with the same value, as the article form does on every keystroke
      // in the body, doesn't force a layout.
      rerender(<TitleForm onSubmit={() => {}} />);
      rerender(<TitleForm onSubmit={() => {}} />);
      expect(scrollHeight).toHaveBeenCalledOnce();

      // A value set without an input event, here cleaned by toSingleLine, is fitted.
      scrollHeight.mockReturnValue(72);
      fireEvent.change(title, { target: { value: "Connect\nto the VPN off campus" } });
      expect(title.value).toBe("Connect to the VPN off campus");
      expect(title.style.height).toBe("72px");
      const fits = scrollHeight.mock.calls.length;
      rerender(<TitleForm onSubmit={() => {}} />);
      expect(scrollHeight).toHaveBeenCalledTimes(fits);
    });
  });
});
