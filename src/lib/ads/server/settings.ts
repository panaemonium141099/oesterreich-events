/**
 * Laufzeit-Stand der Werbung aus der Datenbank, eine Minute im Speicher:
 *   - Schalter (`ad_config_versions`, die jüngste gültige Zeile),
 *   - erkannte Wellen (`traffic_signatures`, gepflegt vom Traffic-Audit),
 *   - Grenzwerte (`ops_private_config`), die nicht im öffentlichen Repo stehen.
 *
 * Alle drei Tabellen liest nur der Server (service_role). Schlägt das Lesen
 * fehl, gilt höchstens zehn Minuten lang der letzte bekannte Stand, danach
 * ist Werbung aus.
 */

import { createClient } from '@supabase/supabase-js';
import { AD_UNIT_KEYS, type AdUnitKey } from '../ad-units';

export interface AdFlags {
  global: boolean;
  units: Record<AdUnitKey, boolean>;
}

export interface TrafficSignature {
  ua: string;
  /** Länderkürzel oder '*' (alle außer den Heimatländern). */
  country: string;
  /** Welche Referrer die Welle trägt. */
  ref_mode: 'leer' | 'google' | 'alle';
}

export interface AdSettings {
  configId: number | null;
  /** Letzter eingetragener Kontostand: Google schränkt gerade ein. */
  accountLimited: boolean;
  flags: AdFlags;
  signatures: TrafficSignature[];
  /** Höchstzahl erlaubter Entscheidungen je Adresse und Stunde. */
  maxPerAddressHour: number;
}

const FRESH_MS = 60_000;
const STALE_MS = 10 * 60_000;

export function parseFlags(raw: unknown): AdFlags {
  const src = (raw ?? {}) as { global?: unknown; units?: Record<string, unknown> };
  const units = {} as Record<AdUnitKey, boolean>;
  // Nur ein ausdrückliches true schaltet ein.
  for (const key of AD_UNIT_KEYS) units[key] = src.units?.[key] === true;
  return { global: src.global === true, units };
}

export function adsServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

async function readSettings(): Promise<AdSettings> {
  const db = adsServiceClient();
  if (!db) throw new Error('SUPABASE_SERVICE_ROLE_KEY fehlt');
  const now = new Date().toISOString();
  const [config, signatures, guard] = await Promise.all([
    db.from('ad_config_versions').select('id, flags, account').lte('valid_from', now)
      .order('valid_from', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
    db.from('traffic_signatures').select('ua, country, ref_mode').eq('restrict_ads', true).gt('expires_at', now).limit(500),
    db.from('ops_private_config').select('value').eq('key', 'ads_guard').maybeSingle(),
  ]);
  const error = config.error ?? signatures.error ?? guard.error;
  if (error) throw new Error(error.message);
  const max = Number((guard.data?.value as { maxPerAddressHour?: unknown } | null)?.maxPerAddressHour);
  if (!Number.isFinite(max) || max <= 0) throw new Error("ops_private_config 'ads_guard' fehlt oder ist unvollständig");
  return {
    configId: config.data ? Number(config.data.id) : null,
    accountLimited: (config.data?.account as { limit?: unknown } | null)?.limit === 'eingeschraenkt',
    flags: parseFlags(config.data?.flags),
    signatures: (signatures.data ?? []) as TrafficSignature[],
    maxPerAddressHour: max,
  };
}

let cached: { at: number; value: AdSettings } | null = null;
let inFlight: Promise<AdSettings> | null = null;

/** Wirft, wenn es keinen brauchbaren Stand gibt: der Aufrufer sagt dann Nein. */
export async function loadAdSettings(): Promise<AdSettings> {
  const age = cached ? Date.now() - cached.at : Infinity;
  if (cached && age < FRESH_MS) return cached.value;
  inFlight ??= readSettings()
    .then((value) => {
      cached = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      inFlight = null;
    });
  try {
    return await inFlight;
  } catch (err) {
    console.error('[ads] Einstellungen nicht lesbar:', err instanceof Error ? err.message : err);
    if (cached && age < STALE_MS) return cached.value;
    throw err;
  }
}

/** Nach dem Umlegen eines Schalters: der nächste Aufruf liest neu. */
export function resetAdSettings(): void {
  cached = null;
}
