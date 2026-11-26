export function handleHealth(): Response {
  return Response.json({ ok: true, service: "modulo7-worker" }, { status: 200 });
}
