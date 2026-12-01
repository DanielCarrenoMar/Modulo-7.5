import { QueryClient } from "@tanstack/react-query";

export function createQueryClient(): QueryClient {
  return Reflect.construct(QueryClient, [
    {
      defaultOptions: {
        queries: {
          networkMode: "always",
          retry: false,
          staleTime: 60_000,
        },
      },
    },
  ]) as QueryClient;
}
