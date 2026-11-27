import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  authenticateWithPat,
  blockAllCanvasNetworkRequests,
  getLinkOrButton,
  setNavigatorOnline,
} from "../../test/helpers.ts";

describe("PWA connectivity indicator and last-sync status", () => {
  it("shows an online status indicator and last-sync timestamp after initial sync completes", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    expect(await screen.findByText(/en línea|online|conectad[oa]/i)).toBeInTheDocument();
    expect(await screen.findByText(/última sincronización|sincronizad[oa]/i)).toBeInTheDocument();
  });

  it("switches immediately between offline and online indicators when connectivity changes", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await screen.findByText(/en línea|online|conectad[oa]/i);

    await user.click(getLinkOrButton(/Ingeniería de Software II/i));
    await screen.findByRole("tab", { name: /^inicio$/i });

    setNavigatorOnline(false);

    expect(await screen.findByText(/sin conexión|offline/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toBeInTheDocument();

    setNavigatorOnline(true);

    expect(await screen.findByText(/en línea|online|conectad[oa]/i)).toBeInTheDocument();
    expect(screen.queryByText(/sin conexión|modo offline/i)).not.toBeInTheDocument();
  });

  it("persists the last-sync timestamp across reload when relaunched offline", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await screen.findByText(/última sincronización|sincronizad[oa]/i);

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);

    expect(await screen.findByText(/sin conexión|offline/i)).toBeInTheDocument();
    expect(await screen.findByText(/última sincronización|sincronizad[oa]/i)).toBeInTheDocument();
  });
});
