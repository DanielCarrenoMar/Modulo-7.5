export interface CanvasPaginationLinks {
  current?: string;
  next?: string;
  prev?: string;
  first?: string;
  last?: string;
}

type PaginationRelation = keyof CanvasPaginationLinks;

const ALLOWED_RELATIONS: Readonly<Record<string, PaginationRelation>> = {
  current: "current",
  next: "next",
  prev: "prev",
  first: "first",
  last: "last",
};

export function parseCanvasLinkHeader(
  linkHeader: string | null | undefined,
): CanvasPaginationLinks {
  if (!linkHeader || !linkHeader.trim()) {
    return {};
  }

  const links: CanvasPaginationLinks = {};
  const segments = linkHeader.split(",");

  for (const rawSegment of segments) {
    const segment = rawSegment.trim();
    if (!segment) {
      continue;
    }

    const match = /^<([^>]+)>\s*(;.*)$/.exec(segment);
    if (!match) {
      continue;
    }

    const url = match[1]?.trim();
    const params = match[2];
    if (!url || !params) {
      continue;
    }

    const relMatch = /;\s*rel\s*=\s*"?([a-zA-Z]+)"?/i.exec(params);
    const relKey = relMatch?.[1]?.toLowerCase();
    if (!relKey) {
      continue;
    }

    const relation = ALLOWED_RELATIONS[relKey];
    if (relation) {
      links[relation] = url;
    }
  }

  return links;
}
