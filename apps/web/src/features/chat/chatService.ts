import type { CanvasCourseUser } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { getQueryClient } from "../../app/queryClient.ts";
import {
  createCanvasRepository,
  type CanvasConversation,
} from "../../lib/canvas/canvasRepository.ts";
import { profileQueryOptions } from "../../lib/canvas/queries.ts";
import { getStoredPeopleForCourses, saveCoursePeople } from "../../lib/sync/db.ts";

export function useUserProfile(token: string) {
  return useQuery(profileQueryOptions(token));
}

export function useConversationDetail(token: string, conversationId: number | null) {
  return useQuery({
    queryKey: ["chat", "conversation", token, conversationId],
    queryFn: () => createCanvasRepository(token).getConversation(conversationId!),
    enabled: Boolean(token && conversationId),
  });
}

export function useChatRecipients(token: string, searchQuery: string, enabled: boolean) {
  return useQuery({
    queryKey: ["chat", "recipients", token, searchQuery],
    queryFn: () => createCanvasRepository(token).searchRecipients(searchQuery),
    enabled: Boolean(token && enabled),
  });
}

export function useChatCoursePeople(token: string, favoriteCourseIds: number[], enabled: boolean) {
  const favoriteCourseIdsKey = favoriteCourseIds.join(",");
  return useQuery({
    queryKey: ["chat", "course-people", token, favoriteCourseIdsKey],
    enabled: Boolean(token && favoriteCourseIds.length > 0 && enabled),
    queryFn: async () => {
      const client = createCanvasRepository(token);
      const cached = await getStoredPeopleForCourses(favoriteCourseIds);
      const cachedByCourse = new Map<number, CanvasCourseUser[]>();
      for (const person of cached) {
        const list = cachedByCourse.get(person.courseId);
        if (list) {
          list.push(person);
        } else {
          cachedByCourse.set(person.courseId, [person]);
        }
      }
      const perCourse = await Promise.all(
        favoriteCourseIds.map(async (courseId) => {
          try {
            const people = await client.getCoursePeople(courseId);
            await saveCoursePeople(courseId, people);
            return people;
          } catch {
            return cachedByCourse.get(courseId) ?? [];
          }
        }),
      );
      return perCourse.flat();
    },
  });
}

export function updateConversationDetailCache(
  token: string,
  conversationId: number,
  updater: (prev: CanvasConversation | undefined) => CanvasConversation,
): void {
  getQueryClient().setQueryData<CanvasConversation>(
    ["chat", "conversation", token, conversationId],
    updater,
  );
}
