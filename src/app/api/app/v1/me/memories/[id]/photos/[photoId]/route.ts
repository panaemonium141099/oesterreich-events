/**
 * DELETE /api/app/v1/me/memories/[id]/photos/[photoId] — ein Foto aus einem
 * Fotoalbum löschen, samt Datei im Bucket.
 *
 * Mit `Authorization: Bearer <Zugangstoken>`. Erlaubt für den, der das Foto
 * hochgeladen hat, und für den, der das Album angelegt hat (sonst 403; 404,
 * wenn es Album oder Foto nicht gibt oder das Foto zu einem anderen Album
 * gehört). Antwort `{ ok: true, filesLeft }`.
 *
 * Nicht umkehrbar. Regeln: `src/lib/app-api/memories.ts`.
 */
import { NextResponse } from 'next/server';
import { canDeletePhoto, memoryStoragePaths, type MemoryOwnerRow, type MemoryPhotoRow } from '@/lib/app-api/memories';
import { removeMemoryFiles, serviceClient, signedInUserId, UUID } from '@/lib/app-api/memories-server';

export const dynamic = 'force-dynamic';

const PRIVATE = { 'Cache-Control': 'private, no-store' };
const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: PRIVATE });

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; photoId: string }> },
) {
  const { id, photoId } = await params;
  if (!UUID.test(id) || !UUID.test(photoId)) return json({ error: 'Ungültige ID.' }, 400);

  const userId = await signedInUserId();
  if (!userId) return json({ error: 'Bitte melde dich an.' }, 401);

  const admin = serviceClient();
  if (!admin) return json({ error: 'Das Löschen ist gerade nicht möglich.' }, 503);

  const [memory, photo] = await Promise.all([
    admin.from('memories').select('id, created_by').eq('id', id).maybeSingle(),
    admin.from('memory_photos').select('id, memory_id, uploaded_by, image_url').eq('id', photoId).eq('memory_id', id).maybeSingle(),
  ]);
  if (memory.error || photo.error) {
    console.error('[app-api] memories photo delete (lesen):', (memory.error ?? photo.error)!.message);
    return json({ error: 'Das Löschen ist gerade nicht möglich.' }, 503);
  }
  if (!memory.data || !photo.data) return json({ error: 'Dieses Foto gibt es nicht (mehr).' }, 404);

  const row = photo.data as MemoryPhotoRow;
  if (!canDeletePhoto(row, memory.data as MemoryOwnerRow, userId)) {
    return json({ error: 'Dieses Foto kannst du nicht löschen.' }, 403);
  }

  const removed = await admin.from('memory_photos').delete().eq('id', photoId).eq('memory_id', id);
  if (removed.error) {
    console.error('[app-api] memories photo delete (löschen):', removed.error.message);
    return json({ error: 'Das Foto ließ sich nicht löschen.' }, 503);
  }

  const filesLeft = await removeMemoryFiles(admin, memoryStoragePaths([row]));
  return json({ ok: true, filesLeft });
}
