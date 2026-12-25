/**
 * IP-Adresse eines Besuchers für `analytics_events.ip_hash`.
 *
 * Gespeichert wird nie die Adresse, sondern ein HMAC mit einem geheimen
 * Schlüssel, der nur auf dem Server liegt (`ANALYTICS_IP_SECRET`). Ein Hash
 * ohne Geheimnis schützt nicht: es gibt nur rund vier Milliarden
 * IPv4-Adressen, die sind in Minuten durchprobiert. Bis 2026-12-25 stand der
 * Zusatz in diesem öffentlichen Repo.
 *
 * Der HMAC liegt über dem früheren Hash (`legacyHash`), nicht über der Adresse
 * selbst. So lässt sich jede alte Zeile ohne Kenntnis der Adresse in die neue
 * Form überführen, und dieselbe Adresse zählt über den Wechsel hinweg einmal:
 * das Traffic-Audit vergleicht bis zu 72 Stunden und hielte sonst jeden
 * wiederkehrenden Besucher für eine rotierende Adresse. Dieselbe Rechnung
 * steht in SQL in `docs/ops/cloudflare/traffic-audit.py` (`address_sql`).
 *
 * Fehlt der Schlüssel, gibt es keinen Hash (`null`) und einen Fehler im Log.
 * Einen Rückfall auf den alten Zusatz gibt es nicht.
 */

import { createHash, createHmac } from 'node:crypto';

/** Kennzeichnet die Form mit Schlüssel; alte Zeilen haben kein Präfix. */
export const IP_HASH_PREFIX = 'k1:';
const HASH_LENGTH = 16;
/** Ohne Sonderzeichen, damit .env, Docker und psql denselben Wert lesen. */
const SECRET_FORMAT = /^[A-Za-z0-9_-]{32,}$/;

let reported = false;

function secret(): string | null {
  const value = process.env.ANALYTICS_IP_SECRET ?? '';
  if (SECRET_FORMAT.test(value)) return value;
  if (!reported) {
    reported = true;
    console.error(
      `[analytics] ANALYTICS_IP_SECRET ${value ? 'ist unbrauchbar (mindestens 32 Zeichen aus A-Z, a-z, 0-9, _ und -)' : 'fehlt'}: `
      + 'Ereignisse werden ohne ip_hash gespeichert, das Traffic-Audit bewertet sie nicht.',
    );
  }
  return null;
}

/** Form der Zeilen von vor 2026-12-25. Nur noch Zwischenschritt, nie speichern. */
function legacyHash(ip: string): string {
  return createHash('sha256').update(ip + '_analytics_salt').digest('hex').slice(0, HASH_LENGTH);
}

export function hashClientIp(ip: string): string | null {
  const key = secret();
  if (!key) return null;
  return IP_HASH_PREFIX + createHmac('sha256', key).update(legacyHash(ip)).digest('hex').slice(0, HASH_LENGTH);
}
