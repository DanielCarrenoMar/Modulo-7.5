import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";

describe("S3: Updated remote storage consent disclaimer in SettingsPage", () => {
  it("lists user_id, 24h last_seen_at, last_seen_activity_at, and custom events while removing legacy PAT encryption and AI events mentions", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const serverStorageSwitch = await screen.findByRole("switch", {
      name: /almacenamiento remoto/i,
    });
    await user.click(serverStorageSwitch);

    const dialog = await screen.findByRole("dialog");
    const disclaimerText = within(dialog).getByRole("list").textContent ?? dialog.textContent ?? "";

    // Must accurately describe the new remote storage payload
    expect(disclaimerText).toMatch(/user_id|identificador de usuario/i);
    expect(disclaimerText).toMatch(/24\s*h|last_seen_at/i);
    expect(disclaimerText).toMatch(/last_seen_activity_at|novedades/i);
    expect(disclaimerText).toMatch(/eventos personalizados/i);
    expect(disclaimerText).toMatch(/eventos.*eliminados/i);
    expect(disclaimerText).toMatch(/colores de materias/i);

    // Must NOT contain obsolete mentions of storing encrypted PAT or legacy AI events
    expect(disclaimerText).not.toMatch(/AES-256-GCM/i);
    expect(disclaimerText).not.toMatch(/token personal.*cifrado|cifrado.*token/i);
    expect(disclaimerText).not.toMatch(/eventos de ia|evaluaciones de ia/i);
  });
});
