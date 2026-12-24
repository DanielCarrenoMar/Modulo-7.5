import { describe, expect, it } from "vitest";
import {
  hasReplyBlock,
  parseReplyMessage,
  serializeReplyMessage,
  stripReplyBlock,
} from "./chatReply.ts";

describe("chatReply serialization", () => {
  it("serializes message text before the reply block and parses both new and legacy formats", () => {
    const serialized = serializeReplyMessage(
      {
        messageId: 9001,
        authorName: "María Gómez",
        preview: "¿Ya subieron el documento de arquitectura?",
      },
      "Sí, ya está listo en Canvas.",
    );

    expect(serialized.startsWith("Sí, ya está listo en Canvas.\n---M7-REPLY-START---")).toBe(true);

    const parsed = parseReplyMessage(serialized);
    expect(parsed.reply).toEqual({
      version: 1,
      messageId: 9001,
      authorName: "María Gómez",
      preview: "¿Ya subieron el documento de arquitectura?",
    });
    expect(parsed.text).toBe("Sí, ya está listo en Canvas.");
    expect(stripReplyBlock(serialized)).toBe("Sí, ya está listo en Canvas.");

    const legacy =
      '---M7-REPLY-START---\n{"version":1,"messageId":9001,"authorName":"María Gómez","preview":"Prev"}\n---M7-REPLY-END---\nRespuesta legacy';
    expect(parseReplyMessage(legacy)).toEqual({
      reply: {
        version: 1,
        messageId: 9001,
        authorName: "María Gómez",
        preview: "Prev",
      },
      text: "Respuesta legacy",
    });
    expect(stripReplyBlock(legacy)).toBe("Respuesta legacy");
  });

  it("strips truncated reply blocks from Canvas last_message previews", () => {
    const truncatedLegacy = '---M7-REPLY-START--- {"version":1,"messageId":49...';
    expect(hasReplyBlock(truncatedLegacy)).toBe(true);
    expect(stripReplyBlock(truncatedLegacy)).toBe("");

    const truncatedNew = 'Sí, ya está listo ---M7-REPLY-START--- {"version":1,"messageId":49...';
    expect(hasReplyBlock(truncatedNew)).toBe(true);
    expect(stripReplyBlock(truncatedNew)).toBe("Sí, ya está listo");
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
    expect(stripReplyBlock(malformed)).toBe("Hola");
  });
});
