import { useQuery } from "@tanstack/react-query";
import { getQueryClient } from "../app/queryClient.ts";
import { createCanvasRepository } from "../repository/canvasRepository.ts";

export function useChatConversations(
  token: string,
  options?: {
    enabled?: boolean;
    refetchInterval?: number | false;
    refetchOnWindowFocus?: boolean;
  },
) {
  return useQuery({
    queryKey: ["chat", "conversations", token],
    queryFn: () => createCanvasRepository(token).listConversations(),
    enabled: options?.enabled ?? Boolean(token),
    ...(options?.refetchInterval !== undefined
      ? { refetchInterval: options.refetchInterval }
      : {}),
    ...(options?.refetchOnWindowFocus !== undefined
      ? { refetchOnWindowFocus: options.refetchOnWindowFocus }
      : {}),
  });
}

export function invalidateChatConversations(token: string): Promise<void> {
  return getQueryClient().invalidateQueries({
    queryKey: ["chat", "conversations", token],
  });
}
