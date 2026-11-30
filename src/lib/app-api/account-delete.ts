/**
 * Konto löschen aus der App (`DELETE /api/app/v1/me`, Store-Pflicht).
 *
 * Gelöscht wird der Nutzer am Auth-Server; daran hängen per Kaskade
 * Profil, Pläne, Gemerktes, Nachrichten, Freundschaften, Feed, Feedback und
 * Einstellungen (Migration 20261130150000 für die Pläne). Vorher regelt
 * diese Datei, was anderen gehört (Entscheidung des Betreibers, 30.11.2026):
 *
 *  - Gruppen, die die Person angelegt hat: gehen an das Mitglied, das am
 *    längsten dabei ist (Rolle `owner`). Ohne andere Mitglieder werden sie
 *    gelöscht, samt Gruppenbild im Bucket.
 *  - Fotoalben, die sie angelegt hat: ihre eigenen Fotos (Zeilen und
 *    Dateien) werden gelöscht; liegen dann noch Fotos anderer darin, geht
 *    das Album an eine dieser Personen, sonst wird es gelöscht.
 *  - Ihre Fotos in fremden Alben: Zeilen und Dateien weg.
 *
 * Analytics-Zeilen bleiben ohne Personenbezug (`user_id` wird NULL),
 * Meldungen bleiben ohne Absender (Prüfung muss nachvollziehbar sein).
 *
 * Die Planung ist pur und getestet; `deleteAccount` führt sie mit dem
 * Service-Schlüssel aus.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface GroupRow {
  id: string;
  created_by: string;
  image_url: string | null;
}
export interface GroupMemberRow {
  group_id: string;
  user_id: string;
  joined_at: string | null;
}
export interface MemoryRow {
  id: string;
  created_by: string;
}
export interface MemoryPhotoRow {
  id: string;
  memory_id: string;
  uploaded_by: string;
  image_url: string | null;
}

export interface HandoverPlan {
  groupsToTransfer: Array<{ groupId: string; newOwner: string }>;
  groupsToDelete: string[];
  memoriesToTransfer: Array<{ memoryId: string; newOwner: string }>;
  memoriesToDelete: string[];
  /** Fotos der Person (eigene und in fremden Alben). */
  photosToDelete: string[];
  /** Dateien in Buckets: Gruppenbilder gelöschter Gruppen, eigene Fotos. */
  files: Array<{ bucket: string; path: string }>;
}

/**
 * Pfad im Storage aus einer öffentlichen URL
 * (`…/storage/v1/object/public/<bucket>/<pfad>`); null für fremde URLs.
 */
export function storageObjectOf(url: string | null | undefined): { bucket: string; path: string } | null {
  if (!url) return null;
  const m = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/.exec(url);
  if (!m) return null;
  return { bucket: m[1], path: decodeURIComponent(m[2]) };
}

const time = (s: string | null) => (s ? Date.parse(s) || 0 : 0);

export function planHandover(input: {
  userId: string;
  ownGroups: GroupRow[];
  /** Mitglieder der eigenen Gruppen (alle, auch die Person selbst). */
  members: GroupMemberRow[];
  ownMemories: MemoryRow[];
  /** Fotos der eigenen Alben (alle) und die eigenen Fotos in fremden Alben. */
  photos: MemoryPhotoRow[];
}): HandoverPlan {
  const { userId } = input;
  const plan: HandoverPlan = {
    groupsToTransfer: [],
    groupsToDelete: [],
    memoriesToTransfer: [],
    memoriesToDelete: [],
    photosToDelete: [],
    files: [],
  };

  for (const g of input.ownGroups) {
    const successor = input.members
      .filter(m => m.group_id === g.id && m.user_id !== userId)
      .sort((a, b) => time(a.joined_at) - time(b.joined_at) || a.user_id.localeCompare(b.user_id))[0];
    if (successor) {
      plan.groupsToTransfer.push({ groupId: g.id, newOwner: successor.user_id });
    } else {
      plan.groupsToDelete.push(g.id);
      const file = storageObjectOf(g.image_url);
      if (file) plan.files.push(file);
    }
  }

  for (const p of input.photos) {
    if (p.uploaded_by !== userId) continue;
    plan.photosToDelete.push(p.id);
    const file = storageObjectOf(p.image_url);
    if (file) plan.files.push(file);
  }

  for (const m of input.ownMemories) {
    const others = input.photos
      .filter(p => p.memory_id === m.id && p.uploaded_by !== userId)
      .map(p => p.uploaded_by)
      .sort();
    if (others.length > 0) plan.memoriesToTransfer.push({ memoryId: m.id, newOwner: others[0] });
    else plan.memoriesToDelete.push(m.id);
  }

  return plan;
}

export interface DeletedCounts {
  plans: number;
  saved: number;
  photos: number;
  messages: number;
  groupsTransferred: number;
  groupsDeleted: number;
  albumsTransferred: number;
  albumsDeleted: number;
}

/** PostgREST-Filter im Query-String: Listen höchstens so lang. */
const IN_CHUNK = 200;

async function countRows(admin: SupabaseClient, table: string, column: string, userId: string): Promise<number> {
  const { count, error } = await admin.from(table).select('id', { count: 'exact', head: true }).eq(column, userId);
  if (error) throw new Error(`${table} zählen: ${error.message}`);
  return count ?? 0;
}

async function check<T extends { error: { message: string } | null }>(what: string, p: PromiseLike<T>): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r;
}

/**
 * Führt die Löschung aus. Wirft bei jedem Fehler vor dem Löschen am
 * Auth-Server; schlägt erst das Löschen des Nutzers fehl, sind Übergaben
 * schon geschehen (sie sind auch ohne Löschung harmlos: das Konto besteht
 * dann weiter, nur ohne Besitz an fremden Gruppen und Alben).
 */
export async function deleteAccount(admin: SupabaseClient, userId: string): Promise<DeletedCounts> {
  const [groups, memories, ownPhotos] = await Promise.all([
    check('Gruppen', admin.from('groups').select('id, created_by, image_url').eq('created_by', userId).limit(1000)),
    check('Alben', admin.from('memories').select('id, created_by').eq('created_by', userId).limit(1000)),
    check('Fotos', admin.from('memory_photos').select('id, memory_id, uploaded_by, image_url').eq('uploaded_by', userId).limit(1000)),
  ]);
  const ownGroups = (groups.data ?? []) as GroupRow[];
  const ownMemories = (memories.data ?? []) as MemoryRow[];

  const members: GroupMemberRow[] = [];
  const groupIds = ownGroups.map(g => g.id);
  for (let i = 0; i < groupIds.length; i += IN_CHUNK) {
    const r = await check('Mitglieder', admin.from('group_members').select('group_id, user_id, joined_at').in('group_id', groupIds.slice(i, i + IN_CHUNK)).limit(1000));
    members.push(...((r.data ?? []) as GroupMemberRow[]));
  }
  const photos: MemoryPhotoRow[] = [...((ownPhotos.data ?? []) as MemoryPhotoRow[])];
  const memoryIds = ownMemories.map(m => m.id);
  for (let i = 0; i < memoryIds.length; i += IN_CHUNK) {
    const r = await check('Albumfotos', admin.from('memory_photos').select('id, memory_id, uploaded_by, image_url').in('memory_id', memoryIds.slice(i, i + IN_CHUNK)).neq('uploaded_by', userId).limit(1000));
    photos.push(...((r.data ?? []) as MemoryPhotoRow[]));
  }

  const plan = planHandover({ userId, ownGroups, members, ownMemories, photos });

  const [plans, saved, dms, groupMessages] = await Promise.all([
    countRows(admin, 'plans', 'user_id', userId),
    countRows(admin, 'saved_events', 'user_id', userId),
    countRows(admin, 'direct_messages', 'sender_id', userId),
    countRows(admin, 'group_messages', 'user_id', userId),
  ]);

  for (const t of plan.groupsToTransfer) {
    await check('Gruppe übergeben', admin.from('groups').update({ created_by: t.newOwner }).eq('id', t.groupId));
    await check('Rolle setzen', admin.from('group_members').update({ role: 'owner' }).eq('group_id', t.groupId).eq('user_id', t.newOwner));
  }
  for (const t of plan.memoriesToTransfer) {
    await check('Album übergeben', admin.from('memories').update({ created_by: t.newOwner }).eq('id', t.memoryId));
  }
  for (let i = 0; i < plan.photosToDelete.length; i += IN_CHUNK) {
    await check('Fotos löschen', admin.from('memory_photos').delete().in('id', plan.photosToDelete.slice(i, i + IN_CHUNK)));
  }
  for (let i = 0; i < plan.memoriesToDelete.length; i += IN_CHUNK) {
    await check('Alben löschen', admin.from('memories').delete().in('id', plan.memoriesToDelete.slice(i, i + IN_CHUNK)));
  }
  // Gruppen ohne andere Mitglieder löscht die Kaskade mit dem Konto; die
  // Bilddateien nicht, deshalb hier.
  const byBucket = new Map<string, string[]>();
  for (const f of plan.files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  for (const [bucket, paths] of byBucket) {
    const { error } = await admin.storage.from(bucket).remove(paths);
    // Eine fehlende Datei ist kein Grund, das Konto zu behalten.
    if (error) console.error(`[account-delete] Dateien in ${bucket}:`, error.message);
  }

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw new Error(`Auth-Nutzer löschen: ${error.message}`);

  return {
    plans,
    saved,
    photos: plan.photosToDelete.length,
    messages: dms + groupMessages,
    groupsTransferred: plan.groupsToTransfer.length,
    groupsDeleted: plan.groupsToDelete.length,
    albumsTransferred: plan.memoriesToTransfer.length,
    albumsDeleted: plan.memoriesToDelete.length,
  };
}
