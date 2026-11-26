export function createHeaders(init?: HeadersInit): Headers {
  return Reflect.construct(Headers, init ? [init] : []) as Headers;
}

export function createResponse(body: BodyInit | null, init?: ResponseInit): Response {
  return Reflect.construct(Response, init ? [body, init] : [body]) as Response;
}
