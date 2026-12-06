import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  parseTelegramMarkdown,
  type BlockNode,
  type InlineNode,
} from "../features/chat/telegramMarkdown.ts";

export type MarkdownContentVariant = "default" | "inverted";

interface MarkdownContentProps {
  text: string;
  variant?: MarkdownContentVariant;
  className?: string;
}

function SpoilerSpan({ children, inverted }: { children: ReactNode; inverted: boolean }) {
  const [revealed, setRevealed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        setRevealed((prev) => !prev);
      }}
      aria-label={revealed ? "Ocultar spoiler" : "Mostrar spoiler"}
      className={`inline cursor-pointer rounded px-1 py-0.5 text-left transition ${
        revealed
          ? inverted
            ? "bg-white/15"
            : "bg-[var(--surface-elevated)]"
          : inverted
            ? "bg-white/30 text-transparent select-none"
            : "bg-[var(--text-secondary)]/30 text-transparent select-none"
      }`}
    >
      {children}
    </button>
  );
}

function renderInlineNodes(nodes: InlineNode[], inverted: boolean, keyPrefix: string): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.text}</Fragment>;
      case "code":
        return (
          <code
            key={key}
            className={`rounded px-1.5 py-0.5 font-mono text-[0.85em] ${
              inverted
                ? "bg-black/20 text-inherit"
                : "border border-[var(--surface-border)]/70 bg-[var(--surface-elevated)] text-[var(--text-primary)]"
            }`}
          >
            {node.text}
          </code>
        );
      case "link": {
        const isMailto = node.href.startsWith("mailto:");
        return (
          <a
            key={key}
            href={node.href}
            target={isMailto ? undefined : "_blank"}
            rel={isMailto ? undefined : "noopener noreferrer"}
            className={`break-all underline underline-offset-2 transition hover:opacity-80 ${
              inverted
                ? "font-medium text-inherit decoration-current/75"
                : "font-medium text-[var(--brand-secondary)] decoration-[var(--brand-secondary)]/60"
            }`}
          >
            {renderInlineNodes(node.children, inverted, key)}
          </a>
        );
      }
      case "bold":
        return (
          <strong key={key} className="font-bold">
            {renderInlineNodes(node.children, inverted, key)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, inverted, key)}
          </em>
        );
      case "underline":
        return (
          <u key={key} className="underline underline-offset-2">
            {renderInlineNodes(node.children, inverted, key)}
          </u>
        );
      case "strike":
        return (
          <del key={key} className="line-through opacity-85">
            {renderInlineNodes(node.children, inverted, key)}
          </del>
        );
      case "spoiler":
        return (
          <SpoilerSpan key={key} inverted={inverted}>
            {renderInlineNodes(node.children, inverted, key)}
          </SpoilerSpan>
        );
    }
  });
}

function renderBlockNode(block: BlockNode, inverted: boolean, idx: number): ReactNode {
  const key = `block-${idx}`;
  switch (block.type) {
    case "paragraph":
      return (
        <p key={key} className="whitespace-pre-wrap break-words">
          {renderInlineNodes(block.children, inverted, key)}
        </p>
      );
    case "heading": {
      const sizeClass =
        block.level === 1
          ? "text-base font-bold"
          : block.level === 2
            ? "text-sm font-bold"
            : "text-sm font-semibold";
      return (
        <p key={key} className={`${sizeClass} whitespace-pre-wrap break-words`}>
          {renderInlineNodes(block.children, inverted, key)}
        </p>
      );
    }
    case "codeblock":
      return (
        <pre
          key={key}
          className={`overflow-x-auto rounded-xl p-2.5 font-mono text-xs leading-relaxed ${
            inverted
              ? "bg-black/25 text-inherit"
              : "border border-[var(--surface-border)]/70 bg-[var(--surface-elevated)] text-[var(--text-primary)]"
          }`}
        >
          <code>{block.code}</code>
        </pre>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className={`border-l-2 pl-2.5 whitespace-pre-wrap break-words ${
            inverted
              ? "border-white/60 opacity-95"
              : "border-[var(--brand-primary)] text-[var(--text-secondary)]"
          }`}
        >
          {renderInlineNodes(block.children, inverted, key)}
        </blockquote>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      const listClass = block.ordered ? "list-decimal" : "list-disc";
      return (
        <ListTag key={key} className={`${listClass} space-y-0.5 pl-5 break-words`}>
          {block.items.map((item, itemIdx) => (
            <li key={`${key}-item-${itemIdx}`}>
              {renderInlineNodes(item, inverted, `${key}-item-${itemIdx}`)}
            </li>
          ))}
        </ListTag>
      );
    }
  }
}

/**
 * Renderiza texto en formato Markdown usando el parser seguro de la aplicación.
 */
export function MarkdownContent({
  text,
  variant = "default",
  className = "space-y-1.5 leading-relaxed",
}: MarkdownContentProps) {
  const blocks = useMemo(() => parseTelegramMarkdown(text), [text]);
  const inverted = variant === "inverted";

  return (
    <div className={className}>
      {blocks.map((block, idx) => renderBlockNode(block, inverted, idx))}
    </div>
  );
}
