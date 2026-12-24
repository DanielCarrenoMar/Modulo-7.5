import { describe, expect, it } from "vitest";
import type { CanvasConversation, CanvasConversationMessage } from "../canvas/canvasRepository.ts";
import {
  applyMarkdownFormat,
  deduplicateConversations,
  extractConversationAssets,
  filterChatMessages,
  formatFirstAndLastName,
  getConversationPreviewText,
  groupMessagesForDisplay,
} from "./chatUtils.ts";

describe("chatUtils", () => {
  it("groups consecutive messages by date and author proximity (5 min window)", () => {
    const now = Date.parse("2026-12-10T16:00:00Z");
    const messages: CanvasConversationMessage[] = [
      { id: 1, created_at: "2026-12-09T14:00:00Z", body: "Ayer 1", author_id: 20 },
      { id: 2, created_at: "2026-12-10T15:00:00Z", body: "Hoy 1", author_id: 20 },
      { id: 3, created_at: "2026-12-10T15:02:00Z", body: "Hoy 2", author_id: 20 },
      { id: 4, created_at: "2026-12-10T15:12:00Z", body: "Hoy 3 (tarde)", author_id: 20 },
      { id: 5, created_at: "2026-12-10T15:13:00Z", body: "Respuesta", author_id: 10 },
    ];

    const groups = groupMessagesForDisplay(messages, now);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.label).toBe("Ayer");
    expect(groups[1]?.label).toBe("Hoy");

    const todayItems = groups[1]!.items;
    expect(todayItems[0]).toMatchObject({ isFirstInGroup: true, isLastInGroup: false });
    expect(todayItems[1]).toMatchObject({ isFirstInGroup: false, isLastInGroup: true });
    expect(todayItems[2]).toMatchObject({ isFirstInGroup: true, isLastInGroup: true });
    expect(todayItems[3]).toMatchObject({ isFirstInGroup: true, isLastInGroup: true });
  });

  it("keeps group conversations distinct while deduplicating 1:1 chats by participant", () => {
    const convs: CanvasConversation[] = [
      {
        id: 10,
        workflow_state: "read",
        participants: [
          { id: 1, name: "Yo" },
          { id: 2, name: "Ana" },
        ],
      },
      {
        id: 11,
        workflow_state: "read",
        participants: [
          { id: 1, name: "Yo" },
          { id: 2, name: "Ana" },
        ],
      },
      {
        id: 20,
        subject: "Equipo Proyecto",
        workflow_state: "read",
        participants: [
          { id: 1, name: "Yo" },
          { id: 2, name: "Ana" },
          { id: 3, name: "Luis" },
        ],
      },
    ];

    const { uniqueConversations } = deduplicateConversations(convs, 1);
    expect(uniqueConversations.map((c) => c.id)).toEqual([10, 20]);
  });

  it("filters messages by text and author and extracts links/calendars", () => {
    const messages: CanvasConversationMessage[] = [
      {
        id: 1,
        created_at: "2026-12-10T12:00:00Z",
        body: "Revisa https://ucab.edu.ve para las notas",
        author_id: 2,
      },
      {
        id: 2,
        created_at: "2026-12-10T12:05:00Z",
        body: '---M7-CALENDAR-START---\n{"version":1,"calendarName":"Parciales","events":[{"title":"Parcial 1","dueAt":"2026-12-15T12:00:00Z"}]}\n---M7-CALENDAR-END---',
        author_id: 1,
      },
    ];

    expect(filterChatMessages(messages, { query: "ucab" }).map((m) => m.id)).toEqual([1]);
    expect(filterChatMessages(messages, { authorId: 1 }).map((m) => m.id)).toEqual([2]);

    const assets = extractConversationAssets(messages);
    expect(assets.links).toEqual(["https://ucab.edu.ve/"]);
    expect(assets.calendars).toHaveLength(1);
    expect(assets.calendars[0]?.payload.calendarName).toBe("Parciales");
  });

  it("applies Telegram Markdown toolbar wrapping on selected text", () => {
    const res = applyMarkdownFormat("hola mundo", 5, 10, "bold");
    expect(res.nextText).toBe("hola **mundo**");
    expect(res.nextSelectionStart).toBe(7);
    expect(res.nextSelectionEnd).toBe(12);
  });

  it("formats first name and first last name from full Canvas names", () => {
    expect(formatFirstAndLastName("María Eugenia Gómez Pérez")).toBe("María Gómez");
    expect(formatFirstAndLastName("Carlos Mendoza Ruiz")).toBe("Carlos Mendoza");
    expect(formatFirstAndLastName("Ana López")).toBe("Ana López");
    expect(formatFirstAndLastName("Gómez Pérez, María Eugenia")).toBe("María Gómez");
    expect(formatFirstAndLastName("Pedro")).toBe("Pedro");
  });

  it("hides truncated reply and calendar markers in conversation previews", () => {
    expect(
      getConversationPreviewText('---M7-REPLY-START--- {"version":1,"messageId":49...'),
    ).toBe("Respondió a un mensaje");
    expect(
      getConversationPreviewText(
        'Nos vemos a las 4 ---M7-REPLY-START--- {"version":1,"messageId":49...',
      ),
    ).toBe("Nos vemos a las 4");
    expect(
      getConversationPreviewText('---M7-CALENDAR-START--- {"version":1,"calendarName":"Par...'),
    ).toBe("Calendario compartido");
  });
});
