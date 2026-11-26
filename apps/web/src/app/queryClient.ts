import { QueryClient } from "@tanstack/react-query";

export function createQueryClient(): QueryClient {
  return Reflect.construct(QueryClient, [
    {
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: 60_000,
        },
      },
    },
  ]) as QueryClient;
}
