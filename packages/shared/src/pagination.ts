export interface CanvasPaginationLinks {
  current?: string;
  next?: string;
  prev?: string;
  first?: string;
  last?: string;
}

export function parseCanvasLinkHeader(
  _linkHeader: string | null | undefined,
): CanvasPaginationLinks {
  throw Error("Not implemented");
}
