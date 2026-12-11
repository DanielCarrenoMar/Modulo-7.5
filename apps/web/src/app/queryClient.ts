import { QueryClient } from "@tanstack/react-query";

let activeQueryClient: QueryClient | null = null;

export function createQueryClient(): QueryClient {
  const client = Reflect.construct(QueryClient, [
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
  activeQueryClient = client;
  return client;
}

export function getQueryClient(): QueryClient {
  if (!activeQueryClient) {
    return createQueryClient();
  }
  return activeQueryClient;
}
