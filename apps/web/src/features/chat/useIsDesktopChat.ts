import { useEffect, useState } from "react";

const DESKTOP_CHAT_MEDIA_QUERY = "(min-width: 1024px)";

function readIsDesktop(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(DESKTOP_CHAT_MEDIA_QUERY).matches;
}

export function useIsDesktopChat(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(readIsDesktop);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mediaQuery = window.matchMedia(DESKTOP_CHAT_MEDIA_QUERY);
    const update = () => {
      setIsDesktop(mediaQuery.matches);
    };
    update();
    mediaQuery.addEventListener("change", update);
    return () => {
      mediaQuery.removeEventListener("change", update);
    };
  }, []);

  return isDesktop;
}
