import { describe, expect, it } from "vitest";
import { parseReplyMessage, serializeReplyMessage, stripReplyBlock } from "./chatReply.ts";

describe("chatReply serialization", () => {
  it("serializes and parses a reply block preserving message text", () => {
    const serialized = serializeReplyMessage(
      {
        messageId: 9001,
        authorName: "María Gómez",
        preview: "¿Ya subieron el documento de arquitectura?",
      },
      "Sí, ya está listo en Canvas.",
    );

    const parsed = parseReplyMessage(serialized);
    expect(parsed.reply).toEqual({
      version: 1,
      messageId: 9001,
      authorName: "María Gómez",
      preview: "¿Ya subieron el documento de arquitectura?",
    });
    expect(parsed.text).toBe("Sí, ya está listo en Canvas.");
    expect(stripReplyBlock(serialized)).toBe("Sí, ya está listo en Canvas.");
  });

  it("truncates long previews and falls back cleanly on malformed blocks", () => {
    const longPreview = "a".repeat(200);
    const serialized = serializeReplyMessage(
      {
        messageId: 42,
        authorName: "Carlos",
        preview: longPreview,
      },
      "Recibido",
    );

    const parsed = parseReplyMessage(serialized);
    expect(parsed.reply?.preview.length).toBe(140);
    expect(parsed.reply?.preview.endsWith("...")).toBe(true);

    const malformed = "---M7-REPLY-START---\n{bad json\n---M7-REPLY-END---\nHola";
    expect(parseReplyMessage(malformed)).toEqual({
      reply: null,
      text: malformed,
    });
  });
});
