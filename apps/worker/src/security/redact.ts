export function redactSecrets(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/(authorization|x-api-key)\s*:\s*[^\s,;]+/gi, "$1: [REDACTED]");
}
