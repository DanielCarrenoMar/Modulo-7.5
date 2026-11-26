export function createRequest(url: string, init?: RequestInit): Request {
  return Reflect.construct(Request, init ? [url, init] : [url]) as Request;
}

export function createResponse(body: BodyInit | null, init?: ResponseInit): Response {
  return Reflect.construct(Response, init ? [body, init] : [body]) as Response;
}

export function createHeaders(init?: HeadersInit): Headers {
  return Reflect.construct(Headers, init ? [init] : []) as Headers;
}
