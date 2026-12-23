import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as canvasSession from "../../../lib/auth/canvasSession.ts";
import * as pushApi from "../../../lib/platform/pushApi.ts";
import { FeedbackFormCard } from "./FeedbackFormCard.tsx";

describe("FeedbackFormCard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(canvasSession, "usePat").mockReturnValue("test-pat");
  });

  it("validates required title and description", async () => {
    render(<FeedbackFormCard appVersion="v1.0.0" />);

    fireEvent.click(screen.getByRole("button", { name: "Enviar sugerencia" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/título breve/i);

    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Mi idea" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar sugerencia" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Describe brevemente/i);
  });

  it("submits feedback and renders confirmation link to the created GitHub issue", async () => {
    const submitSpy = vi.spyOn(pushApi, "submitFeedbackOnWorker").mockResolvedValue({
      ok: true,
      issue: {
        number: 42,
        url: "https://github.com/DanielCarrenoMar/Modulo-7.5/issues/42",
        title: "[Mejora] Mejorar filtros",
      },
    });

    render(<FeedbackFormCard appVersion="v1.0.0" />);

    fireEvent.click(screen.getByRole("button", { name: "Mejora" }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Mejorar filtros" } });
    fireEvent.change(screen.getByLabelText("Descripción"), {
      target: { value: "Permitir filtrar por NRC." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar sugerencia" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/issue #42/i);
    });
    expect(submitSpy).toHaveBeenCalledWith(
      "test-pat",
      expect.objectContaining({
        type: "mejora",
        title: "Mejorar filtros",
        description: "Permitir filtrar por NRC.",
        metadata: expect.objectContaining({ appVersion: "v1.0.0" }),
      }),
    );
    const link = screen.getByRole("link", { name: /Ver en GitHub/i });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/DanielCarrenoMar/Modulo-7.5/issues/42",
    );
  });
});
