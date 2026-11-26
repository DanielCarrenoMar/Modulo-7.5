const FAVORITE_COURSE_PATH_PATTERN = /^\/canvas\/api\/v1\/users\/self\/favorites\/courses\/(\d+)$/;

export function isCanvasProxyMethodAllowed(method: string, pathname: string): boolean {
  const normalizedMethod = method.toUpperCase();
  if (normalizedMethod === "GET") {
    return true;
  }
  if (normalizedMethod === "POST" || normalizedMethod === "DELETE") {
    return FAVORITE_COURSE_PATH_PATTERN.test(pathname);
  }
  return false;
}
