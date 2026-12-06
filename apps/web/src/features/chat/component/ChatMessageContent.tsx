import { MarkdownContent } from "../../../ui/MarkdownContent.tsx";

interface ChatMessageContentProps {
  text: string;
  isMine: boolean;
}

export function ChatMessageContent({ text, isMine }: ChatMessageContentProps) {
  return <MarkdownContent text={text} variant={isMine ? "inverted" : "default"} />;
}
