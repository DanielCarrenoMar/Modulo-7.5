const FAVORITE_COURSE_PATH_PATTERN = /^\/canvas\/api\/v1\/users\/self\/favorites\/courses\/(\d+)$/;
const ASSIGNMENT_UPLOAD_PREFLIGHT_PATH_PATTERN =
  /^\/canvas\/api\/v1\/courses\/(\d+)\/assignments\/(\d+)\/submissions\/self\/files$/;
const ASSIGNMENT_SUBMISSION_PATH_PATTERN =
  /^\/canvas\/api\/v1\/courses\/(\d+)\/assignments\/(\d+)\/submissions$/;

export function isCanvasProxyMethodAllowed(method: string, pathname: string): boolean {
  const normalizedMethod = method.toUpperCase();
  if (normalizedMethod === "GET") {
    return true;
  }
  if (normalizedMethod === "POST") {
    return (
      FAVORITE_COURSE_PATH_PATTERN.test(pathname) ||
      ASSIGNMENT_UPLOAD_PREFLIGHT_PATH_PATTERN.test(pathname) ||
      ASSIGNMENT_SUBMISSION_PATH_PATTERN.test(pathname)
    );
  }
  if (normalizedMethod === "DELETE") {
    return FAVORITE_COURSE_PATH_PATTERN.test(pathname);
  }
  return false;
}
