export function createHeaders(init?: HeadersInit): Headers {
  return Reflect.construct(Headers, init ? [init] : []) as Headers;
}
