const FAVORITE_COURSE_PATH_PATTERN = /^\/canvas\/api\/v1\/users\/self\/favorites\/courses\/(\d+)$/;
const ASSIGNMENT_UPLOAD_PREFLIGHT_PATH_PATTERN =
  /^\/canvas\/api\/v1\/courses\/(\d+)\/assignments\/(\d+)\/submissions\/self\/files$/;
const ASSIGNMENT_SUBMISSION_PATH_PATTERN =
  /^\/canvas\/api\/v1\/courses\/(\d+)\/assignments\/(\d+)\/submissions$/;
const CONVERSATIONS_COLLECTION_PATH_PATTERN = /^\/canvas\/api\/v1\/conversations$/;
const CONVERSATION_ADD_MESSAGE_PATH_PATTERN =
  /^\/canvas\/api\/v1\/conversations\/(\d+)\/add_message$/;
const CONVERSATION_ITEM_PATH_PATTERN = /^\/canvas\/api\/v1\/conversations\/(\d+)$/;
const DASHBOARD_POSITIONS_PATH_PATTERN = /^\/canvas\/api\/v1\/users\/self\/dashboard_positions$/;
const USER_COLOR_PATH_PATTERN = /^\/canvas\/api\/v1\/users\/self\/colors\/[a-z]+_\d+$/;
const USER_FILES_UPLOAD_PREFLIGHT_PATH_PATTERN = /^\/canvas\/api\/v1\/users\/self\/files$/;

export function isCanvasProxyMethodAllowed(method: string, pathname: string): boolean {
  const normalizedMethod = method.toUpperCase();
  if (normalizedMethod === "GET") {
    return true;
  }
  if (normalizedMethod === "POST") {
    return (
      FAVORITE_COURSE_PATH_PATTERN.test(pathname) ||
      ASSIGNMENT_UPLOAD_PREFLIGHT_PATH_PATTERN.test(pathname) ||
      ASSIGNMENT_SUBMISSION_PATH_PATTERN.test(pathname) ||
      CONVERSATIONS_COLLECTION_PATH_PATTERN.test(pathname) ||
      CONVERSATION_ADD_MESSAGE_PATH_PATTERN.test(pathname) ||
      USER_FILES_UPLOAD_PREFLIGHT_PATH_PATTERN.test(pathname)
    );
  }
  if (normalizedMethod === "PUT") {
    return (
      CONVERSATION_ITEM_PATH_PATTERN.test(pathname) ||
      DASHBOARD_POSITIONS_PATH_PATTERN.test(pathname) ||
      USER_COLOR_PATH_PATTERN.test(pathname)
    );
  }
  if (normalizedMethod === "DELETE") {
    return FAVORITE_COURSE_PATH_PATTERN.test(pathname);
  }
  return false;
}
