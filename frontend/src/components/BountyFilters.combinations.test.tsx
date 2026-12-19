import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BountyFilters, BountyFiltersProps } from "./BountyFilters";

function setup(overrides: Partial<BountyFiltersProps> = {}) {
  const props: BountyFiltersProps = {
    status: "all",
    tag: "",
    q: "",
    sort: "created",
    order: "desc",
    onStatusChange: vi.fn(),
    onTagChange: vi.fn(),
    onQueryChange: vi.fn(),
    onSortChange: vi.fn(),
    onOrderChange: vi.fn(),
    onReset: vi.fn(),
    ...overrides,
  };
  const utils = render(<BountyFilters {...props} />);
  return { props, ...utils };
}

describe("BountyFilters combinations", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["all", "open", "claimed", "disputed", "completed", "cancelled"] as const)(
    "calls onStatusChange with %s",
    (status) => {
      const { props } = setup({ status: status === "all" ? "open" : "all" });
      const label = status.charAt(0).toUpperCase() + status.slice(1);
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(props.onStatusChange).toHaveBeenCalledWith(status);
    }
  );

  it("marks only the active status as pressed", () => {
    setup({ status: "claimed" });
    expect(screen.getByRole("button", { name: "Claimed" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Open" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("calls onTagChange with the typed tag", () => {
    const { props } = setup();
    fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "bug" } });
    expect(props.onTagChange).toHaveBeenCalledWith("bug");
  });

  it("debounces the keyword search before calling onQueryChange", () => {
    const { props } = setup();
    const input = screen.getByLabelText("Search");
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.change(input, { target: { value: "ab" } });
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(props.onQueryChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(props.onQueryChange).toHaveBeenCalledTimes(1);
    expect(props.onQueryChange).toHaveBeenCalledWith("ab");
  });

  it("changes sort field and order", () => {
    const { props } = setup();
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "reward" } });
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "asc" } });
    expect(props.onSortChange).toHaveBeenCalledWith("reward");
    expect(props.onOrderChange).toHaveBeenCalledWith("asc");
  });

  it("fires independent callbacks for a combination of filters", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Disputed" }));
    fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "docs" } });
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "deadline" } });
    expect(props.onStatusChange).toHaveBeenCalledWith("disputed");
    expect(props.onTagChange).toHaveBeenCalledWith("docs");
    expect(props.onSortChange).toHaveBeenCalledWith("deadline");
    expect(props.onReset).not.toHaveBeenCalled();
  });

  it("calls onReset and reflects reset values from the parent", () => {
    const { props, rerender } = setup({ status: "open", tag: "bug", q: "x", sort: "reward", order: "asc" });
    expect((screen.getByLabelText("Search") as HTMLInputElement).value).toBe("x");
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(props.onReset).toHaveBeenCalledTimes(1);

    rerender(<BountyFilters {...props} status="all" tag="" q="" sort="created" order="desc" />);
    expect((screen.getByLabelText("Search") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Tag") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Sort by") as HTMLSelectElement).value).toBe("created");
    expect((screen.getByLabelText("Order") as HTMLSelectElement).value).toBe("desc");
  });
});
