/**
 * Server-Teil des Album-Löschens: Anmeldung prüfen, Zeilen lesen und
 * löschen, Dateien entfernen. Regeln und Pfadrechnung stehen pur in
 * `memories.ts`.
 *
 * Nur für Route-Handler (Service-Schlüssel).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { MEMORIES_BUCKET } from './memories';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Der angemeldete Nutzer (Bearer-Token der App oder Cookie der Website), sonst null. */
export async function signedInUserId(): Promise<string | null> {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Client mit Service-Schlüssel; null, wenn die Umgebung fehlt. */
export function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/**
 * Dateien aus dem Bucket entfernen, in Paketen. Liefert, wie viele Pfade
 * nicht entfernt werden konnten: die Zeilen sind dann schon gelöscht, die
 * Dateien bleiben liegen und stehen mit Pfad im Log.
 */
export async function removeMemoryFiles(admin: SupabaseClient, paths: string[]): Promise<number> {
  let failed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const { error } = await admin.storage.from(MEMORIES_BUCKET).remove(batch);
    if (error) {
      failed += batch.length;
      console.error('[app-api] memories: Dateien nicht entfernt:', error.message, batch.join(', '));
    }
  }
  return failed;
}
