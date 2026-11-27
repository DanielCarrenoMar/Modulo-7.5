import type { CanvasModuleItemType } from "@modulo7/shared";
import {
  ArrowSquareOut,
  Article,
  CaretDown,
  ChatCircleText,
  Exam,
  File,
  FileAudio,
  FileCode,
  FileDoc,
  FileImage,
  FilePdf,
  FilePpt,
  FileVideo,
  FileXls,
  FileZip,
  Link as LinkIcon,
  NotePencil,
} from "@phosphor-icons/react";

interface IconProps {
  className?: string;
}

export type FileIconKind =
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "image"
  | "video"
  | "audio"
  | "archive"
  | "code"
  | "generic";

const FILE_EXTENSION_TO_KIND: Readonly<Record<string, FileIconKind>> = {
  pdf: "pdf",
  doc: "document",
  docx: "document",
  odt: "document",
  rtf: "document",
  txt: "document",
  xls: "spreadsheet",
  xlsx: "spreadsheet",
  csv: "spreadsheet",
  ods: "spreadsheet",
  tsv: "spreadsheet",
  ppt: "presentation",
  pptx: "presentation",
  odp: "presentation",
  key: "presentation",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  bmp: "image",
  ico: "image",
  avif: "image",
  heic: "image",
  mp4: "video",
  mov: "video",
  avi: "video",
  mkv: "video",
  webm: "video",
  m4v: "video",
  wmv: "video",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  m4a: "audio",
  flac: "audio",
  aac: "audio",
  zip: "archive",
  rar: "archive",
  "7z": "archive",
  tar: "archive",
  gz: "archive",
  bz2: "archive",
  xz: "archive",
  js: "code",
  jsx: "code",
  ts: "code",
  tsx: "code",
  py: "code",
  java: "code",
  c: "code",
  cpp: "code",
  h: "code",
  hpp: "code",
  cs: "code",
  go: "code",
  rs: "code",
  rb: "code",
  php: "code",
  html: "code",
  css: "code",
  scss: "code",
  json: "code",
  xml: "code",
  yaml: "code",
  yml: "code",
  sql: "code",
  sh: "code",
  md: "code",
};

export function getFileIconKind(title?: string): FileIconKind {
  if (!title) {
    return "generic";
  }
  const match = /\.([a-z0-9]+)$/i.exec(title.trim());
  if (!match?.[1]) {
    return "generic";
  }
  return FILE_EXTENSION_TO_KIND[match[1].toLowerCase()] ?? "generic";
}

export function ChevronDownIcon({ className = "h-4 w-4" }: IconProps) {
  return <CaretDown weight="bold" aria-hidden="true" className={className} />;
}

const FILE_KIND_ICONS = {
  pdf: FilePdf,
  document: FileDoc,
  spreadsheet: FileXls,
  presentation: FilePpt,
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  archive: FileZip,
  code: FileCode,
  generic: File,
} as const;

interface ModuleItemIconProps {
  type: Exclude<CanvasModuleItemType, "SubHeader">;
  title?: string;
  className?: string;
}

export function ModuleItemIcon({
  type,
  title,
  className = "h-4 w-4 shrink-0 text-[var(--brand-secondary)]",
}: ModuleItemIconProps) {
  switch (type) {
    case "Page":
      return (
        <Article
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-Page"
          className={className}
        />
      );

    case "Assignment":
      return (
        <NotePencil
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-Assignment"
          className={className}
        />
      );

    case "File": {
      const kind = getFileIconKind(title);
      const FileIconComponent = FILE_KIND_ICONS[kind];
      return (
        <FileIconComponent
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-File"
          data-file-kind={kind}
          className={className}
        />
      );
    }

    case "Quiz":
      return (
        <Exam
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-Quiz"
          className={className}
        />
      );

    case "Discussion":
      return (
        <ChatCircleText
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-Discussion"
          className={className}
        />
      );

    case "ExternalUrl":
      return (
        <LinkIcon
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-ExternalUrl"
          className={className}
        />
      );

    case "ExternalTool":
      return (
        <ArrowSquareOut
          weight="regular"
          aria-hidden="true"
          data-testid="module-item-icon-ExternalTool"
          className={className}
        />
      );
  }
}
