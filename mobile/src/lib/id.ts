/** RFC4122-style v4 id; used as the idempotency key (clientId) of a sale. */
export function newClientId(): string {
  const g = (globalThis as any).crypto;
  if (g?.randomUUID) return g.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${hex(3)}-${hex(12)}`;
}
