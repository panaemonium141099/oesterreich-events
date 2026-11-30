/**
 * Blockieren (`/api/app/v1/me/blocks`, Store-Pflicht).
 *
 * Durchgesetzt wird in der Datenbank (Migration 20261130150000): RESTRICTIVE-
 * Policies blenden für den Blockierenden Nachrichten, Gruppen-Beiträge,
 * Pinnwand, Feed, Kommentare, Fotos, Benachrichtigungen, Freundschafts-
 * anfragen und Event-Einladungen der blockierten Person aus, und die
 * blockierte Person kann ihn nicht mehr in Gruppen aufnehmen. Hier kommt
 * dazu: eine bestehende Freundschaft endet (sonst könnte die Person über
 * die Freundesliste weiter Direktnachrichten schicken). Die blockierte
 * Person bekommt keine Mitteilung.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export async function blockUser(
  supabase: SupabaseClient,
  admin: SupabaseClient,
  me: string,
  other: string,
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('user_blocks')
    .upsert({ blocker_id: me, blocked_id: other }, { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true });
  if (error) return { error: error.message };
  // Freundschaft in beide Richtungen beenden; die RLS erlaubt das Löschen
  // nur der eigenen Zeilen, beide Richtungen sind eigene. Der Service-
  // Schlüssel deckt den Fall ab, dass eine Policy das künftig enger zieht.
  const { error: friendError } = await admin
    .from('friendships')
    .delete()
    .or(`and(requester_id.eq.${me},addressee_id.eq.${other}),and(requester_id.eq.${other},addressee_id.eq.${me})`);
  return { error: friendError?.message ?? null };
}
