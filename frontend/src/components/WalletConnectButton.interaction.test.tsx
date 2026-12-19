import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WalletConnectButton } from "./WalletConnectButton";

const ADDRESS = "GCONNECTEDADDRESS1234567890";

describe("WalletConnectButton interaction and state", () => {
  it("calls onConnect exactly once per click and not on render", () => {
    const onConnect = vi.fn();
    render(<WalletConnectButton address={null} onConnect={onConnect} />);
    expect(onConnect).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "Connect wallet" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onConnect).toHaveBeenCalledTimes(2);
  });

  it("treats an empty address as disconnected", () => {
    render(<WalletConnectButton address="" onConnect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Connect wallet" })).toBeInTheDocument();
  });

  it("renders only the copy button, not Connect wallet, when connected", () => {
    const onConnect = vi.fn();
    render(<WalletConnectButton address={ADDRESS} onConnect={onConnect} />);
    expect(screen.queryByRole("button", { name: "Connect wallet" })).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("transitions from disconnected to connected when the address prop arrives", () => {
    const { rerender } = render(<WalletConnectButton address={null} onConnect={vi.fn()} />);
    rerender(<WalletConnectButton address={ADDRESS} onConnect={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Connect wallet" })).toBeNull();
    expect(screen.getByTitle(ADDRESS)).toBeInTheDocument();
  });
});
