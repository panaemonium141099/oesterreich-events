/**
 * DELETE /api/app/v1/me/memories/[id] — ein Fotoalbum löschen, samt Fotos,
 * Teilnehmern, Feed-Einträgen und den Dateien im Bucket.
 *
 * Mit `Authorization: Bearer <Zugangstoken>`. Nur wer das Album angelegt
 * hat (403 für alle anderen, 404 wenn es das Album nicht gibt). Antwort
 * `{ ok: true, photos, filesLeft }`: `filesLeft` zählt Dateien, die sich
 * nicht entfernen ließen (die Zeilen sind trotzdem weg).
 *
 * Nicht umkehrbar. Regeln: `src/lib/app-api/memories.ts`.
 */
import { NextResponse } from 'next/server';
import { canDeleteMemory, memoryStoragePaths, type MemoryOwnerRow, type MemoryPhotoRow } from '@/lib/app-api/memories';
import { removeMemoryFiles, serviceClient, signedInUserId, UUID } from '@/lib/app-api/memories-server';
import { POSTGREST_MAX_ROWS } from '@/lib/db/fetch-all';

export const dynamic = 'force-dynamic';

const PRIVATE = { 'Cache-Control': 'private, no-store' };
const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: PRIVATE });

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: 'Ungültige Album-ID.' }, 400);

  const userId = await signedInUserId();
  if (!userId) return json({ error: 'Bitte melde dich an.' }, 401);

  const admin = serviceClient();
  if (!admin) return json({ error: 'Das Löschen ist gerade nicht möglich.' }, 503);

  const memory = await admin.from('memories').select('id, created_by').eq('id', id).maybeSingle();
  if (memory.error) {
    console.error('[app-api] memories delete (album lesen):', memory.error.message);
    return json({ error: 'Das Löschen ist gerade nicht möglich.' }, 503);
  }
  if (!memory.data) return json({ error: 'Dieses Album gibt es nicht (mehr).' }, 404);
  if (!canDeleteMemory(memory.data as MemoryOwnerRow, userId)) {
    return json({ error: 'Nur wer das Album angelegt hat, kann es löschen.' }, 403);
  }

  // Erst die Adressen merken: mit dem Album verschwinden die Foto-Zeilen.
  const photos = await admin.from('memory_photos').select('image_url').eq('memory_id', id).limit(POSTGREST_MAX_ROWS);
  if (photos.error) {
    console.error('[app-api] memories delete (fotos lesen):', photos.error.message);
    return json({ error: 'Das Löschen ist gerade nicht möglich.' }, 503);
  }
  const rows = (photos.data ?? []) as Array<Pick<MemoryPhotoRow, 'image_url'>>;

  const removed = await admin.from('memories').delete().eq('id', id).eq('created_by', userId);
  if (removed.error) {
    console.error('[app-api] memories delete (album löschen):', removed.error.message);
    return json({ error: 'Das Album ließ sich nicht löschen.' }, 503);
  }

  const filesLeft = await removeMemoryFiles(admin, memoryStoragePaths(rows));
  return json({ ok: true, photos: rows.length, filesLeft });
}
