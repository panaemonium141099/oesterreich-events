/**
 * IP-Adresse des Besuchers hinter Cloudflare und Caddy.
 *
 * Der ERSTE Eintrag von X-Forwarded-For ist frei wählbar: Cloudflare hängt die
 * echte Adresse nur an, Caddy danach die von Cloudflare. Verlässlich ist
 * deshalb der vorletzte Eintrag. Kommt jemand an Cloudflare vorbei, verwirft
 * Caddy die mitgeschickte Liste und es gibt genau einen Eintrag.
 */
export function clientAddress(headers: Headers): string {
  const chain = (headers.get('x-forwarded-for') ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  return chain.at(-2) ?? chain[0] ?? headers.get('x-real-ip') ?? 'unknown';
}
