import { fixtureProfile } from "@modulo7/shared/fixtures";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

const MOCK_CONVERSATIONS = [
  {
    id: 701,
    subject: "Proyecto Final",
    workflow_state: "unread",
    last_message: "¿Ya subieron el documento de arquitectura?",
    last_message_at: "2026-12-04T15:30:00Z",
    message_count: 2,
    participants: [
      { id: fixtureProfile.id, name: fixtureProfile.name },
      { id: 3001, name: "María Gómez", avatar_url: null },
    ],
  },
];

const MOCK_CONVERSATION_DETAIL = {
  id: 701,
  subject: "Proyecto Final",
  workflow_state: "unread",
  participants: [
    { id: fixtureProfile.id, name: fixtureProfile.name },
    { id: 3001, name: "María Gómez", avatar_url: null },
  ],
  messages: [
    {
      id: 9001,
      created_at: "2026-12-04T15:25:00Z",
      body: 'Hola, aquí tienes las fechas del parcial.\n---M7-CALENDAR-START---\n{"version":1,"calendarName":"Ingeniería de Software II","events":[{"title":"Parcial 2 Compartido","dueAt":"2026-12-16T00:00:00-04:00","description":"Temas 4 y 5","weightPercent":25,"courseId":101,"courseName":"Ingeniería de Software II"}]}\n---M7-CALENDAR-END---',
      author_id: 3001,
    },
    {
      id: 9002,
      created_at: "2026-12-04T15:30:00Z",
      body: "¿Ya subieron el documento de arquitectura?",
      author_id: fixtureProfile.id,
    },
  ],
};

describe("S6 & S7: Telegram-style Chat over Canvas Inbox and Shared Calendar cards", () => {
  it("replaces Novedades with Chat in BottomNav and lists Canvas conversations", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
    );

    await authenticateWithPat(user);

    const nav = screen.getByRole("navigation", { name: /navegación principal/i });
    const chatTab = within(nav).getByRole("link", { name: /chat/i });
    expect(chatTab).toHaveAttribute("href", "/chat");

    await user.click(chatTab);
    expect(
      await screen.findByRole("heading", { level: 1, name: /conversación/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /nuevo chat/i })).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: /buscar personas o chats/i })).toBeInTheDocument();
    expect(await screen.findByText("María Gómez")).toBeInTheDocument();
    expect(screen.getByText(/¿Ya subieron el documento de arquitectura\?/)).toBeInTheDocument();
  });

  it("shows all recipients without existing conversations, filters via search bar, and starts a new conversation on click", async () => {
    const user = userEvent.setup();
    const createdPayloads: Array<{ recipients?: string[]; body?: string }> = [];

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/search/recipients", () =>
        HttpResponse.json([
          { id: "3002", name: "Prof. Carlos Ruiz", full_name: "Prof. Carlos Ruiz", type: "user" },
          { id: "3003", name: "Ana Pérez", full_name: "Ana Pérez", type: "user" },
        ]),
      ),
      http.post("*/canvas/api/v1/conversations", async ({ request }) => {
        const body = (await request.json()) as { recipients?: string[]; body?: string };
        createdPayloads.push(body);
        return HttpResponse.json([
          {
            id: 702,
            subject: "",
            workflow_state: "read",
            last_message: body.body ?? "",
            last_message_at: "2026-12-05T12:00:00Z",
            participants: [
              { id: fixtureProfile.id, name: fixtureProfile.name },
              { id: 3002, name: "Prof. Carlos Ruiz" },
            ],
            messages: [
              {
                id: 9101,
                created_at: "2026-12-05T12:00:00Z",
                body: body.body ?? "",
                author_id: fixtureProfile.id,
              },
            ],
          },
        ]);
      }),
      http.get("*/canvas/api/v1/conversations/702", () =>
        HttpResponse.json({
          id: 702,
          subject: "",
          workflow_state: "read",
          participants: [
            { id: fixtureProfile.id, name: fixtureProfile.name },
            { id: 3002, name: "Prof. Carlos Ruiz" },
          ],
          messages: [
            {
              id: 9101,
              created_at: "2026-12-05T12:00:00Z",
              body: "Hola profesor, tengo una duda.",
              author_id: fixtureProfile.id,
            },
          ],
        }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    expect(await screen.findByText("María Gómez")).toBeInTheDocument();
    expect(await screen.findByText("Prof. Carlos Ruiz")).toBeInTheDocument();
    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: /buscar personas o chats/i });
    await user.type(searchInput, "Carlos");
    expect(screen.getByText("Prof. Carlos Ruiz")).toBeInTheDocument();
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();

    await user.click(screen.getByText("Prof. Carlos Ruiz"));
    const composer = await screen.findByPlaceholderText(/escribe un mensaje/i);
    await user.type(composer, "Hola profesor, tengo una duda.");
    await user.click(screen.getByRole("button", { name: /enviar/i }));

    await waitFor(() => {
      expect(createdPayloads).toEqual([
        { recipients: ["3002"], body: "Hola profesor, tengo una duda." },
      ]);
    });
  });

  it("loads users from favorite course people even when search/recipients returns empty", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/search/recipients", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/101/users", () =>
        HttpResponse.json([
          { id: 4001, name: "Laura Méndez", enrollments: [{ type: "StudentEnrollment" }] },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    expect(await screen.findByText("Laura Méndez")).toBeInTheDocument();
  });

  it("opens a conversation, renders sent/received bubbles, sends a text message, and supports contact picker", async () => {
    const user = userEvent.setup();
    const sentMessages: Array<{ body: string }> = [];

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json(MOCK_CONVERSATION_DETAIL),
      ),
      http.put("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({ id: 701, workflow_state: "read" }),
      ),
      http.post("*/canvas/api/v1/conversations/701/add_message", async ({ request }) => {
        const payload = (await request.json()) as { body?: string };
        sentMessages.push({ body: payload.body ?? "" });
        // Canvas add_message returns only the newly created message in `messages`
        return HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9003,
              created_at: "2026-12-04T15:35:00Z",
              body: payload.body ?? "",
              author_id: fixtureProfile.id,
            },
          ],
        });
      }),
      http.get("*/canvas/api/v1/search/recipients", () =>
        HttpResponse.json([
          { id: "3002", name: "Prof. Carlos Ruiz", full_name: "Prof. Carlos Ruiz", type: "user" },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    // Conversation view renders existing text message and composer
    expect(
      await screen.findByText("¿Ya subieron el documento de arquitectura?"),
    ).toBeInTheDocument();

    const composer = screen.getByPlaceholderText(/escribe un mensaje|mensaje/i);
    await user.type(composer, "Sí, ya lo subimos hoy.");
    await user.click(screen.getByRole("button", { name: /^enviar$/i }));

    await waitFor(() => {
      expect(sentMessages.some((msg) => msg.body.includes("Sí, ya lo subimos hoy."))).toBe(true);
    });

    expect(screen.getByText("¿Ya subieron el documento de arquitectura?")).toBeInTheDocument();
    expect(screen.getByText("Sí, ya lo subimos hoy.")).toBeInTheDocument();
  });

  it("detects structured shared calendar messages, renders 'Agregar al calendario' card, imports into custom events without duplicates, and allows sharing calendar from chat", async () => {
    const user = userEvent.setup();
    const sentMessages: Array<{ body: string }> = [];

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json(MOCK_CONVERSATION_DETAIL),
      ),
      http.put("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({ id: 701, workflow_state: "read" }),
      ),
      http.post("*/canvas/api/v1/conversations/701/add_message", async ({ request }) => {
        const payload = (await request.json()) as { body?: string };
        sentMessages.push({ body: payload.body ?? "" });
        return HttpResponse.json(MOCK_CONVERSATION_DETAIL);
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    // Interactive card detected from structured calendar message (without duplicate plain text)
    expect(await screen.findByText("Parcial 2 Compartido")).toBeInTheDocument();
    expect(
      screen.queryByText(/Hola, aquí tienes las fechas del parcial\./),
    ).not.toBeInTheDocument();

    const addToCalendarBtn = screen.getByRole("button", { name: /agregar al calendario/i });
    await user.click(addToCalendarBtn);

    // Confirmation dialog before importing
    const confirmImportDialog = await screen.findByRole("dialog");
    expect(
      within(confirmImportDialog).getByRole("heading", {
        name: /agregar eventos al calendario/i,
      }),
    ).toBeInTheDocument();
    await user.click(within(confirmImportDialog).getByRole("button", { name: /cancelar/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^agregar al calendario$/i })).toBeInTheDocument();

    // Confirm import
    await user.click(screen.getByRole("button", { name: /agregar al calendario/i }));
    const confirmDialog2 = await screen.findByRole("dialog");
    await user.click(within(confirmDialog2).getByRole("button", { name: /confirmar y agregar/i }));

    // Visual confirmation after import + duplicate prevention
    expect(
      await screen.findByRole("button", { name: /agregado al calendario/i }),
    ).toBeInTheDocument();

    // Share calendar button inside the unified AttachMenu
    await user.click(screen.getByRole("button", { name: /^adjuntar$/i }));
    const shareCalendarBtn = screen.getByRole("menuitem", { name: /compartir calendario/i });
    await user.click(shareCalendarBtn);

    const shareDialog = await screen.findByRole("dialog");
    expect(
      within(shareDialog).getByText(/todo el calendario|materia|eventos/i),
    ).toBeInTheDocument();

    const confirmShareBtn = within(shareDialog).getByRole("button", {
      name: /enviar|compartir/i,
    });
    await user.click(confirmShareBtn);

    await waitFor(() => {
      expect(sentMessages.length).toBeGreaterThanOrEqual(1);
    });
  });

  it("includes sent conversations (scope=sent) and uses last_authored_message when newer or when last_message is null", async () => {
    const user = userEvent.setup();
    const requestedScopes: Array<string | null> = [];

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", ({ request }) => {
        const scope = new URL(request.url).searchParams.get("scope");
        requestedScopes.push(scope);
        if (scope === "sent") {
          return HttpResponse.json([
            {
              ...MOCK_CONVERSATIONS[0],
              last_authored_message: "Mi respuesta más reciente.",
              last_authored_message_at: "2026-12-05T11:00:00Z",
            },
            {
              id: 703,
              subject: "Consulta",
              workflow_state: "read",
              last_message: null,
              last_message_at: null,
              last_authored_message: "Hola, envié el avance.",
              last_authored_message_at: "2026-12-05T10:00:00Z",
              message_count: 1,
              participants: [
                { id: fixtureProfile.id, name: fixtureProfile.name },
                { id: 3004, name: "Luis Martínez", avatar_url: null },
              ],
            },
          ]);
        }
        return HttpResponse.json(MOCK_CONVERSATIONS);
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    expect(await screen.findByText("Luis Martínez")).toBeInTheDocument();
    expect(screen.getByText(/Hola, envié el avance\./)).toBeInTheDocument();
    expect(screen.getByText(/Mi respuesta más reciente\./)).toBeInTheDocument();
    expect(screen.getAllByText("María Gómez")).toHaveLength(1);
    expect(requestedScopes).toContain("sent");
  });

  it("renders Telegram-style markdown and auto-detected links inside chat messages", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9501,
              created_at: "2026-12-04T16:00:00Z",
              body: [
                "**Entrega lista** con _detalles_ y `pnpm test`.",
                "> Revisa [el repo](https://github.com/modulo7/app) o entra a docs.modulo7.app",
                "- Item uno",
                "- Escribe a ayuda@modulo7.app",
              ].join("\n"),
              author_id: 3001,
            },
          ],
        }),
      ),
      http.put("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({ id: 701, workflow_state: "read" }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    const boldText = await screen.findByText("Entrega lista");
    expect(boldText.tagName).toBe("STRONG");

    const italicText = screen.getByText("detalles");
    expect(italicText.tagName).toBe("EM");

    const codeText = screen.getByText("pnpm test");
    expect(codeText.tagName).toBe("CODE");

    const mdLink = screen.getByRole("link", { name: "el repo" });
    expect(mdLink).toHaveAttribute("href", "https://github.com/modulo7/app");
    expect(mdLink).toHaveAttribute("target", "_blank");
    expect(mdLink).toHaveAttribute("rel", "noopener noreferrer");

    const bareLink = screen.getByRole("link", { name: "docs.modulo7.app" });
    expect(bareLink).toHaveAttribute("href", "https://docs.modulo7.app/");
    expect(bareLink).toHaveAttribute("target", "_blank");

    const emailLink = screen.getByRole("link", { name: "ayuda@modulo7.app" });
    expect(emailLink).toHaveAttribute("href", "mailto:ayuda@modulo7.app");
  });

  it("shows 'En la app' badge for registered participants and recipients", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () =>
        HttpResponse.json([
          {
            id: 701,
            subject: "Duda",
            workflow_state: "read",
            last_message: "Hola",
            last_message_at: "2026-12-04T12:00:00Z",
            participants: [
              { id: fixtureProfile.id, name: fixtureProfile.name, registered_in_app: true },
              { id: 3001, name: "María Gómez", registered_in_app: true },
            ],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/search/recipients", () =>
        HttpResponse.json([
          { id: 3002, name: "Carlos Pérez", full_name: "Carlos Pérez", registered_in_app: true },
          { id: 3003, name: "Ana Fuera", full_name: "Ana Fuera", registered_in_app: false },
        ]),
      ),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({
          id: 701,
          subject: "Duda",
          workflow_state: "read",
          participants: [
            { id: fixtureProfile.id, name: fixtureProfile.name, registered_in_app: true },
            { id: 3001, name: "María Gómez", registered_in_app: true },
          ],
          messages: [],
        }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    await screen.findByText("María Gómez");
    await screen.findByText("Carlos Pérez");
    await screen.findByText("Ana Fuera");

    // María Gómez (conversation) + Carlos Pérez (recipient) => 2 badges
    expect(screen.getAllByText("En la app")).toHaveLength(2);

    // Entering María Gómez's conversation also shows the badge in the header
    await user.click(screen.getByText("María Gómez"));
    expect(await screen.findByText("En la app")).toBeInTheDocument();
  });

  it("sorts messages chronologically (oldest first, newest last) even when Canvas returns newest first", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9203,
              created_at: "2026-12-04T15:35:00Z",
              body: "Mensaje más reciente",
              author_id: fixtureProfile.id,
            },
            {
              id: 9201,
              created_at: "2026-12-04T15:20:00Z",
              body: "Mensaje más antiguo",
              author_id: 3001,
            },
            {
              id: 9202,
              created_at: "2026-12-04T15:25:00Z",
              body: "Mensaje intermedio",
              author_id: 3001,
            },
          ],
        }),
      ),
      http.put("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({ id: 701, workflow_state: "read" }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    const first = await screen.findByText("Mensaje más antiguo");
    const middle = screen.getByText("Mensaje intermedio");
    const last = screen.getByText("Mensaje más reciente");

    expect(first.compareDocumentPosition(middle) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(middle.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("supports mobile back badge, mark all as read, emoji picker, markdown toolbar, Shift+Enter newline, Enter send, and quoted replies", async () => {
    const user = userEvent.setup();
    const sentBodies: string[] = [];
    let markedAllRead = false;

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () =>
        HttpResponse.json([
          {
            ...MOCK_CONVERSATIONS[0],
            workflow_state: "unread",
          },
          {
            id: 702,
            subject: "Lab",
            workflow_state: "unread",
            last_message: "Hola",
            last_message_at: "2026-12-04T15:20:00Z",
            participants: [
              { id: fixtureProfile.id, name: fixtureProfile.name },
              { id: 3005, name: "Pedro Ruiz", avatar_url: null },
            ],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json(MOCK_CONVERSATION_DETAIL),
      ),
      http.put("*/canvas/api/v1/conversations/701", () => {
        markedAllRead = true;
        return HttpResponse.json({ id: 701, workflow_state: "read" });
      }),
      http.put("*/canvas/api/v1/conversations/702", () => {
        markedAllRead = true;
        return HttpResponse.json({ id: 702, workflow_state: "read" });
      }),
      http.post("*/canvas/api/v1/conversations/701/add_message", async ({ request }) => {
        const payload = (await request.json()) as { body?: string };
        sentBodies.push(payload.body ?? "");
        return HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9099,
              created_at: "2026-12-04T16:00:00Z",
              body: payload.body ?? "",
              author_id: fixtureProfile.id,
            },
          ],
        });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    // Unread counter and "Marcar todos como leídos"
    expect(await screen.findByText(/2 chats sin leer/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /marcar todos como leídos/i }));
    await waitFor(() => {
      expect(markedAllRead).toBe(true);
    });

    // Enter conversation in mobile mode -> general header shows recipient name and back button to /chat
    await user.click(screen.getByText("María Gómez"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "María Gómez" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^volver$/i })).toBeInTheDocument();

    // Long-press an existing message to enter selection mode, then click Responder
    const targetReplyMsg = await screen.findByText("¿Ya subieron el documento de arquitectura?");
    fireEvent.pointerDown(targetReplyMsg, { button: 0, clientX: 10, clientY: 10 });
    await new Promise((resolve) => setTimeout(resolve, 500));
    await user.click(await screen.findByRole("button", { name: /^responder$/i }));
    expect(screen.getByText(/respondiendo a/i)).toBeInTheDocument();

    // Toggle markdown toolbar + insert emoji + Shift+Enter newline + Enter submit
    await user.click(screen.getByRole("button", { name: /formato de texto/i }));
    expect(screen.getByRole("toolbar", { name: /formato de mensaje/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^emojis$/i }));
    const emojiDialog = await screen.findByRole("dialog", { name: /selector de emojis/i });
    expect(emojiDialog).toHaveClass("right-0");
    expect(
      await screen.findByRole("button", { name: /animales y naturaleza/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /banderas/i })).toBeInTheDocument();

    const emojiSearch = await screen.findByLabelText(/buscar emoji/i);
    await user.type(emojiSearch, "fire");
    expect(await screen.findByRole("button", { name: "🔥" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "🔥" }));

    const composer = screen.getByPlaceholderText(/escribe un mensaje/i);
    await user.type(composer, " Primera línea{Shift>}{Enter}{/Shift}Segunda línea{Enter}");

    await waitFor(() => {
      expect(sentBodies).toHaveLength(1);
    });
    expect(sentBodies[0]).toContain("---M7-REPLY-START---");
    expect(sentBodies[0]).toContain("🔥 Primera línea\nSegunda línea");
  });

  it("renders Telegram Master-Detail layout on desktop and supports MiddleSearch & ChatInfoPanel", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({
        matches: query === "(min-width: 1024px)",
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;

    try {
      const user = userEvent.setup();
      mswServer.use(
        http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
        http.get("*/canvas/api/v1/conversations/701", () =>
          HttpResponse.json({
            ...MOCK_CONVERSATION_DETAIL,
            messages: [
              ...MOCK_CONVERSATION_DETAIL.messages,
              {
                id: 9005,
                created_at: "2026-12-04T15:40:00Z",
                body: "Mira https://ucab.edu.ve para más info",
                author_id: 3001,
              },
            ],
          }),
        ),
        http.put("*/canvas/api/v1/conversations/701", () =>
          HttpResponse.json({ id: 701, workflow_state: "read" }),
        ),
      );

      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /chat/i }));

      // Desktop placeholder shown alongside sidebar
      expect(await screen.findByText(/selecciona un chat/i)).toBeInTheDocument();
      expect(await screen.findByText("María Gómez")).toBeInTheDocument();

      await user.click(screen.getByText("María Gómez"));

      // Sidebar remains visible alongside active conversation
      expect(await screen.findByText(/para más info/i)).toBeInTheDocument();
      expect(
        screen.getByRole("searchbox", { name: /buscar personas o chats/i }),
      ).toBeInTheDocument();

      // Open MiddleSearch and filter
      await user.click(screen.getByRole("button", { name: /buscar en este chat/i }));
      const msgSearch = screen.getByRole("searchbox", { name: /buscar mensajes en el chat/i });
      await user.type(msgSearch, "ucab");
      expect(screen.getByText("1 / 1")).toBeInTheDocument();

      // Open ChatInfoPanel and inspect extracted links
      await user.click(screen.getByRole("button", { name: /información del chat/i }));
      await user.click(screen.getByRole("button", { name: /enlaces \(1\)/i }));
      expect(screen.getByRole("link", { name: "https://ucab.edu.ve/" })).toBeInTheDocument();

      // No "Seleccionar mensajes" button in header; long-pressing a message activates selection mode
      expect(
        screen.queryByRole("button", { name: /seleccionar mensajes/i }),
      ).not.toBeInTheDocument();
      const targetMsg = screen.getByText(/para más info/i).closest('[id^="message-"]')!;
      fireEvent.pointerDown(targetMsg, { button: 0, clientX: 10, clientY: 10 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(await screen.findByText("1 mensaje")).toBeInTheDocument();

      // Clicking anywhere on another message bubble selects it; deselecting all exits selection mode
      const selectOverlays = screen.getAllByRole("button", {
        name: /seleccionar mensaje completo/i,
      });
      await user.click(selectOverlays[1]!);
      expect(screen.getByText("2 mensajes")).toBeInTheDocument();

      const deselectOverlays = screen.getAllByRole("button", {
        name: /deseleccionar mensaje completo/i,
      });
      await user.click(deselectOverlays[0]!);
      await user.click(deselectOverlays[1]!);
      expect(screen.queryByText(/^\d+ mensajes?$/i)).not.toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("renders real user avatar photos in chat selector conversation and contact items with initials fallback", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () =>
        HttpResponse.json([
          {
            id: 701,
            subject: "Proyecto Final",
            workflow_state: "unread",
            last_message: "Hola",
            last_message_at: "2026-12-04T15:30:00Z",
            message_count: 1,
            participants: [
              { id: fixtureProfile.id, name: fixtureProfile.name },
              {
                id: 3001,
                name: "María Gómez",
                avatar_url: "https://ucab.instructure.com/images/users/maria.png",
              },
            ],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/search/recipients", () =>
        HttpResponse.json([
          {
            id: "3002",
            name: "Prof. Carlos Ruiz",
            full_name: "Prof. Carlos Ruiz",
            avatar_url: "https://ucab.instructure.com/images/users/carlos.png",
            type: "user",
          },
          {
            id: "3003",
            name: "Ana Pérez",
            full_name: "Ana Pérez",
            avatar_url: null,
            type: "user",
          },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    const mariaAvatar = await screen.findByRole("img", { name: "María Gómez" });
    expect(mariaAvatar).toHaveAttribute(
      "src",
      "https://ucab.instructure.com/images/users/maria.png",
    );

    const carlosAvatar = await screen.findByRole("img", { name: "Prof. Carlos Ruiz" });
    expect(carlosAvatar).toHaveAttribute(
      "src",
      "https://ucab.instructure.com/images/users/carlos.png",
    );

    expect(screen.queryByRole("img", { name: "Ana Pérez" })).not.toBeInTheDocument();
    expect(screen.getByText("AP")).toBeInTheDocument();
  });

  it("enriches already-started conversations with directory avatar_url and renders real photo in ChatInfoPanel", async () => {
    window.history.replaceState(null, "", "/");
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () =>
        HttpResponse.json([
          {
            id: 777,
            subject: "Proyecto Final",
            workflow_state: "read",
            last_message: "Hola",
            last_message_at: "2026-12-04T15:30:00Z",
            message_count: 1,
            participants: [
              { id: fixtureProfile.id, name: fixtureProfile.name },
              { id: 3001, name: "María Gómez", avatar_url: null },
            ],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/conversations/777", () =>
        HttpResponse.json({
          id: 777,
          subject: "Proyecto Final",
          workflow_state: "read",
          participants: [
            { id: fixtureProfile.id, name: fixtureProfile.name },
            { id: 3001, name: "María Gómez", avatar_url: null },
          ],
          messages: [
            {
              id: 9001,
              created_at: "2026-12-04T15:25:00Z",
              body: "Mensaje de prueba en detalle",
              author_id: 3001,
            },
          ],
        }),
      ),
      http.get("*/canvas/api/v1/search/recipients", () =>
        HttpResponse.json([
          {
            id: "3001",
            name: "María Gómez",
            full_name: "María Gómez",
            avatar_url: "https://ucab.instructure.com/images/users/maria-dir.png",
            type: "user",
          },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));

    const sidebarAvatar = await screen.findByRole("img", { name: "María Gómez" });
    expect(sidebarAvatar).toHaveAttribute(
      "src",
      "https://ucab.instructure.com/images/users/maria-dir.png",
    );

    await user.click(screen.getByText("María Gómez"));
    expect(await screen.findByText("Mensaje de prueba en detalle")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /información del chat/i }));

    const infoPanel = screen.getByRole("complementary", { name: /información del chat/i });
    const infoAvatar = within(infoPanel).getByRole("img", { name: "María Gómez" });
    expect(infoAvatar).toHaveAttribute(
      "src",
      "https://ucab.instructure.com/images/users/maria-dir.png",
    );
    expect(within(infoPanel).queryByText(/cursos en común/i)).not.toBeInTheDocument();
    const personLink = within(infoPanel).getByRole("link", { name: /María Gómez/i });
    expect(personLink).toHaveAttribute("href", "/people/3001");
  });

  it("caps shared calendar events shown in the chat card to 4 and displays 'y X más...', while showing all events in the import modal", async () => {
    const user = userEvent.setup();

    const manyEventsBody = [
      "---M7-CALENDAR-START---",
      JSON.stringify({
        version: 1,
        calendarName: "Planificación Semestre",
        events: [
          { title: "Evento 1", dueAt: "2026-12-10T23:59:00-04:00", courseName: "Materia A" },
          { title: "Evento 2", dueAt: "2026-12-11T23:59:00-04:00", courseName: "Materia A" },
          { title: "Evento 3", dueAt: "2026-12-12T23:59:00-04:00", courseName: "Materia A" },
          { title: "Evento 4", dueAt: "2026-12-13T23:59:00-04:00", courseName: "Materia A" },
          { title: "Evento 5", dueAt: "2026-12-14T23:59:00-04:00", courseName: "Materia A" },
          { title: "Evento 6", dueAt: "2026-12-15T23:59:00-04:00", courseName: "Materia A" },
        ],
      }),
      "---M7-CALENDAR-END---",
    ].join("\n");

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9601,
              created_at: "2026-12-04T16:00:00Z",
              body: manyEventsBody,
              author_id: 3001,
            },
          ],
        }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    expect(await screen.findByText("Planificación Semestre")).toBeInTheDocument();
    expect(screen.getByText("Evento 1")).toBeInTheDocument();
    expect(screen.getByText("Evento 4")).toBeInTheDocument();
    expect(screen.queryByText("Evento 5")).not.toBeInTheDocument();
    expect(screen.queryByText("Evento 6")).not.toBeInTheDocument();
    expect(screen.getByText("y 2 más...")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /agregar al calendario/i }));
    const confirmDialog = await screen.findByRole("dialog");
    expect(within(confirmDialog).getByText("Evento 5")).toBeInTheDocument();
    expect(within(confirmDialog).getByText("Evento 6")).toBeInTheDocument();
  });

  it("allows replying to any message by swiping it to the right", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9701,
              created_at: "2026-12-04T15:25:00Z",
              body: "Desliza este mensaje para responder",
              author_id: 3001,
            },
          ],
        }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    const msgText = await screen.findByText("Desliza este mensaje para responder");
    const msgRow = msgText.closest("#message-9701");
    expect(msgRow).not.toBeNull();

    fireEvent.pointerDown(msgRow!, { clientX: 120, clientY: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(msgRow!, { clientX: 50, clientY: 102, pointerId: 1 });
    fireEvent.pointerUp(msgRow!, { clientX: 50, clientY: 102, pointerId: 1 });

    expect(await screen.findByText(/Respondiendo a María Gómez/i)).toBeInTheDocument();
    expect(screen.getAllByText("Desliza este mensaje para responder").length).toBeGreaterThanOrEqual(2);
  });

  it("renders image and audio attachments inline, opens large image preview on click, and provides a 3-dots menu to download", async () => {
    const user = userEvent.setup();
    const downloadedUrls: string[] = [];

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json(MOCK_CONVERSATIONS)),
      http.get("*/canvas/api/v1/conversations/701", () =>
        HttpResponse.json({
          ...MOCK_CONVERSATION_DETAIL,
          messages: [
            {
              id: 9801,
              created_at: "2026-12-04T15:25:00Z",
              body: "Mira esta foto",
              author_id: 3001,
              attachments: [
                {
                  id: 501,
                  display_name: "pizarra.png",
                  filename: "pizarra.png",
                  "content-type": "image/png",
                  url: "https://ucab.instructure.com/files/501/download",
                },
              ],
            },
            {
              id: 9802,
              created_at: "2026-12-04T15:26:00Z",
              body: "Escucha el audio",
              author_id: 3001,
              attachments: [
                {
                  id: 502,
                  display_name: "nota-voz.mp3",
                  filename: "nota-voz.mp3",
                  "content-type": "audio/mpeg",
                  url: "https://ucab.instructure.com/files/502/download",
                },
              ],
            },
          ],
        }),
      ),
      http.get("*/canvas/download", ({ request }) => {
        const target = new URL(request.url).searchParams.get("url") ?? "";
        downloadedUrls.push(target);
        if (target.includes("501")) {
          return new HttpResponse(new Uint8Array([137, 80, 78, 71]), {
            headers: { "Content-Type": "image/png" },
          });
        }
        return new HttpResponse(new Uint8Array([73, 68, 51]), {
          headers: { "Content-Type": "audio/mpeg" },
        });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /chat/i }));
    await user.click(await screen.findByText("María Gómez"));

    // Image is rendered inline
    const inlineImg = await screen.findByRole("img", { name: "pizarra.png" });
    expect(inlineImg).toBeInTheDocument();

    // Audio is rendered inline with controls
    const audioEl = await screen.findByLabelText("nota-voz.mp3");
    expect(audioEl.tagName).toBe("AUDIO");
    expect(audioEl).toHaveAttribute("controls");

    // Clicking the image opens the large image preview dialog
    await user.click(screen.getByRole("button", { name: /ampliar imagen pizarra\.png/i }));
    const dialog = await screen.findByRole("dialog", { name: /vista previa de imagen/i });
    expect(within(dialog).getByRole("img", { name: "pizarra.png" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /cerrar vista previa/i }));
    expect(screen.queryByRole("dialog", { name: /vista previa de imagen/i })).not.toBeInTheDocument();

    // 3-dots menu on the message allows downloading the attachment
    const menuButtons = screen.getAllByRole("button", { name: /opciones del mensaje/i });
    expect(menuButtons.length).toBe(2);
    await user.click(menuButtons[0]!);

    const downloadItem = await screen.findByRole("menuitem", { name: /descargar/i });
    const countBeforeClick = downloadedUrls.length;
    await user.click(downloadItem);
    await waitFor(() => {
      expect(downloadedUrls.length).toBeGreaterThan(countBeforeClick);
    });
    expect(downloadedUrls).toContain("https://ucab.instructure.com/files/501/download");
  });
});
