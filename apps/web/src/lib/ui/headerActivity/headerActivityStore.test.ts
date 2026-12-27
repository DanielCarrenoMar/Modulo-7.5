import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearHeaderActivities,
  formatHeaderActivityTitle,
  getActiveHeaderActivity,
  getHeaderActivityByGroup,
  startHeaderActivity,
  useHeaderActivity,
  withHeaderActivity,
} from "./headerActivityStore.ts";

describe("headerActivityStore", () => {
  afterEach(() => {
    clearHeaderActivities();
  });

  it("formats activity titles so they always end with a single ellipsis", () => {
    expect(formatHeaderActivityTitle("Sincronizando archivos")).toBe("Sincronizando archivos...");
    expect(formatHeaderActivityTitle("Sincronizando archivos...")).toBe(
      "Sincronizando archivos...",
    );
    expect(formatHeaderActivityTitle("  Descargando..  ")).toBe("Descargando...");
    expect(formatHeaderActivityTitle("")).toBe("...");
  });

  it("normalizes percent values and keeps updates idempotent after finish", () => {
    const handle = startHeaderActivity({
      title: "Descargando",
      detail: "  Guia.pdf  ",
      percent: 140,
    });

    expect(getActiveHeaderActivity()).toMatchObject({
      title: "Descargando",
      detail: "Guia.pdf",
      percent: 100,
      showProgress: true,
    });

    handle.update({ percent: -10 });
    expect(getActiveHeaderActivity()?.percent).toBe(0);

    handle.update({ percent: Number.NaN });
    expect(getActiveHeaderActivity()?.percent).toBeNull();

    handle.finish();
    handle.update({ title: "Ignorado" });
    handle.finish();
    expect(getActiveHeaderActivity()).toBeNull();
  });

  it("resolves active activity by priority and preserves tie-breaking stability on updates", () => {
    const first = startHeaderActivity({ title: "Primero", priority: 10 });
    const second = startHeaderActivity({ title: "Segundo", priority: 10 });
    expect(getActiveHeaderActivity()?.id).toBe(second.id);

    // Updating the older activity must not steal focus when priorities tie.
    first.update({ percent: 40 });
    expect(getActiveHeaderActivity()?.id).toBe(second.id);

    const urgent = startHeaderActivity({ title: "Urgente", priority: 25 });
    expect(getActiveHeaderActivity()?.id).toBe(urgent.id);

    urgent.finish();
    expect(getActiveHeaderActivity()?.id).toBe(second.id);

    second.finish();
    expect(getActiveHeaderActivity()?.id).toBe(first.id);
  });

  it("isolates activities by group when clearing", () => {
    startHeaderActivity({ title: "Sync", group: "offline-sync", priority: 10 });
    const drive = startHeaderActivity({ title: "Subiendo", group: "drive-upload", priority: 25 });

    expect(getHeaderActivityByGroup("offline-sync")?.title).toBe("Sync");
    expect(getHeaderActivityByGroup("drive-upload")?.id).toBe(drive.id);

    clearHeaderActivities("offline-sync");
    expect(getHeaderActivityByGroup("offline-sync")).toBeNull();
    expect(getActiveHeaderActivity()?.id).toBe(drive.id);
  });

  it("cleans up activity on both success and failure in withHeaderActivity", async () => {
    const value = await withHeaderActivity({ title: "Guardando" }, async (handle) => {
      expect(getActiveHeaderActivity()?.title).toBe("Guardando");
      handle.update({ percent: 50 });
      expect(getActiveHeaderActivity()?.percent).toBe(50);
      return 42;
    });
    expect(value).toBe(42);
    expect(getActiveHeaderActivity()).toBeNull();

    await expect(
      withHeaderActivity({ title: "Fallando" }, async () => {
        expect(getActiveHeaderActivity()?.title).toBe("Fallando");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(getActiveHeaderActivity()).toBeNull();
  });

  it("manages lifecycle declaratively via useHeaderActivity", () => {
    const { rerender, unmount } = renderHook(
      ({ active, detail, percent }: { active: boolean; detail: string; percent: number }) => {
        useHeaderActivity(active ? { title: "Procesando", detail, percent } : null);
      },
      { initialProps: { active: false, detail: "A", percent: 10 } },
    );

    expect(getActiveHeaderActivity()).toBeNull();

    rerender({ active: true, detail: "A", percent: 10 });
    expect(getActiveHeaderActivity()).toMatchObject({
      title: "Procesando",
      detail: "A",
      percent: 10,
    });

    rerender({ active: true, detail: "B", percent: 75 });
    expect(getActiveHeaderActivity()).toMatchObject({
      title: "Procesando",
      detail: "B",
      percent: 75,
    });

    act(() => {
      unmount();
    });
    expect(getActiveHeaderActivity()).toBeNull();
  });
});
