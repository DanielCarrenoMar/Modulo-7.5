import type { SharedCalendarMessagePayload } from "@modulo7/shared";
import { Calendar, FileArrowDown, Link as LinkIcon, UsersThree, X } from "@phosphor-icons/react";
import { useState } from "react";
import { Link } from "react-router";
import type {
  CanvasConversationAttachment,
  CanvasConversationMessage,
  CanvasConversationParticipant,
} from "../../../lib/canvas/canvasRepository.ts";
import { extractConversationAssets } from "../../../lib/domain/chatUtils.ts";
import { ChatUserAvatar, RegisteredInAppBadge } from "./ChatUserItem.tsx";

interface ChatInfoPanelProps {
  title: string;
  subtitle: string;
  isGroup: boolean;
  participants: readonly CanvasConversationParticipant[];
  selfId: number | undefined;
  messages: readonly CanvasConversationMessage[];
  selectedConversationId: number | null;
  onImportCalendar: (cardKey: string, payload: SharedCalendarMessagePayload) => void;
  onDownloadAttachment: (attachment: CanvasConversationAttachment) => void;
  onClose: () => void;
}

type InfoTab = "calendars" | "links" | "files";

export function ChatInfoPanel({
  title,
  subtitle,
  isGroup,
  participants,
  selfId,
  messages,
  selectedConversationId,
  onImportCalendar,
  onDownloadAttachment,
  onClose,
}: ChatInfoPanelProps) {
  const [activeTab, setActiveTab] = useState<InfoTab>("calendars");
  const assets = extractConversationAssets(messages);
  const other = participants.find((p) => p.id !== selfId) ?? participants[0] ?? null;

  return (
    <aside
      id="RightColumn"
      aria-label="Información del chat"
      className="flex h-full min-h-0 w-full flex-col border-l border-[var(--surface-border)]/70 bg-[var(--surface-card)] lg:w-72 lg:shrink-0 xl:w-80"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--surface-border)]/70 px-4">
        <h2 className="text-sm font-bold text-[var(--text-primary)]">Información</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar información"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <X aria-hidden="true" className="h-4 w-4" weight="bold" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {/* Profile summary */}
        {!isGroup && other ? (
          <Link
            to={`/people/${other.id}`}
            className="group flex flex-col items-center gap-2 rounded-2xl p-2 text-center transition hover:bg-[var(--surface-elevated)]/70"
          >
            <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[var(--brand-primary-soft)] text-lg font-bold text-[var(--brand-primary)]">
              <ChatUserAvatar name={title} avatarUrl={other.avatar_url} />
            </div>
            <div>
              <div className="flex items-center justify-center gap-1.5">
                <p className="text-base font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                  {title}
                </p>
                {other.registered_in_app ? <RegisteredInAppBadge /> : null}
              </div>
              {subtitle ? <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p> : null}
            </div>
          </Link>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[var(--brand-primary-soft)] text-lg font-bold text-[var(--brand-primary)]">
              {isGroup ? (
                <UsersThree aria-hidden="true" className="h-7 w-7" weight="bold" />
              ) : (
                <ChatUserAvatar name={title} avatarUrl={other?.avatar_url} />
              )}
            </div>
            <div>
              <div className="flex items-center justify-center gap-1.5">
                <p className="text-base font-bold text-[var(--text-primary)]">{title}</p>
              </div>
              {subtitle ? <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p> : null}
            </div>
          </div>
        )}

        {/* Group members */}
        {isGroup ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold tracking-wide text-[var(--text-secondary)] uppercase">
              Miembros ({participants.length})
            </p>
            <ul className="space-y-1 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] p-2">
              {participants.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
                  <Link
                    to={`/people/${p.id}`}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-0.5 transition hover:text-[var(--brand-primary)]"
                  >
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--brand-primary-soft)] text-[10px] font-bold text-[var(--brand-primary)]">
                      <ChatUserAvatar name={p.name} avatarUrl={p.avatar_url} />
                    </div>
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {selfId !== undefined && p.id === selfId ? `${p.name} (Tú)` : p.name}
                    </span>
                  </Link>
                  {p.registered_in_app ? <RegisteredInAppBadge /> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Assets tabs */}
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setActiveTab("calendars");
              }}
              className={`rounded-lg py-1.5 font-semibold transition ${
                activeTab === "calendars"
                  ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Calendarios ({assets.calendars.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("links");
              }}
              className={`rounded-lg py-1.5 font-semibold transition ${
                activeTab === "links"
                  ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Enlaces ({assets.links.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("files");
              }}
              className={`rounded-lg py-1.5 font-semibold transition ${
                activeTab === "files"
                  ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Archivos ({assets.attachments.length})
            </button>
          </div>

          {activeTab === "calendars" ? (
            assets.calendars.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No hay calendarios compartidos en este chat.
              </p>
            ) : (
              <ul className="space-y-2">
                {assets.calendars.map((item) => (
                  <li
                    key={item.messageId}
                    className="space-y-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] p-2.5 text-xs"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Calendar
                        aria-hidden="true"
                        className="h-4 w-4 text-[var(--brand-primary)]"
                      />
                      <span className="truncate">
                        {item.payload.calendarName || "Calendario compartido"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {item.payload.events.length}{" "}
                      {item.payload.events.length === 1 ? "evento" : "eventos"}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onImportCalendar(
                          `${selectedConversationId}:${item.messageId}`,
                          item.payload,
                        );
                      }}
                      className="w-full rounded-lg bg-[var(--brand-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-primary-fg)] hover:bg-[var(--brand-primary-hover)]"
                    >
                      Agregar al calendario
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {activeTab === "links" ? (
            assets.links.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No hay enlaces compartidos en este chat.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {assets.links.map((href) => (
                  <li key={href}>
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-2.5 py-2 text-xs text-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)]"
                    >
                      <LinkIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate underline">{href}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {activeTab === "files" ? (
            assets.attachments.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No hay archivos adjuntos en este chat.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {assets.attachments.map(({ messageId, attachment }) => (
                  <li key={`${messageId}-${attachment.id}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onDownloadAttachment(attachment);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                    >
                      <FileArrowDown
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                      />
                      <span className="truncate">
                        {attachment.display_name ||
                          attachment.filename ||
                          `Archivo #${attachment.id}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      </div>
    </aside>
  );
}
