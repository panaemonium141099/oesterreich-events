/**
 * Fotoalben löschen (`DELETE /api/app/v1/me/memories/[id]` und
 * `…/photos/[photoId]`).
 *
 * Die Tabellen `memories` und `memory_photos` haben keine DELETE-Regel für
 * Nutzer, und die Dateien liegen im öffentlichen Bucket `memories`: wer nur
 * die Zeile löscht, lässt das Foto unter seiner Adresse abrufbar. Deshalb
 * löscht der Server: er prüft, wer fragt, entfernt die Zeilen mit dem
 * Service-Schlüssel und danach die Dateien.
 *
 * Wer darf was:
 *   - ein Album löscht, wer es angelegt hat;
 *   - ein Foto löscht, wer es hochgeladen hat, oder wer das Album angelegt hat.
 *
 * Mit dem Album gehen seine Fotos, Teilnehmer und Feed-Einträge
 * (Fremdschlüssel mit ON DELETE CASCADE, Prod-Stand 2026-11-30).
 *
 * Diese Datei ist pur: Regeln und Pfadrechnung, keine Datenbank.
 */

export const MEMORIES_BUCKET = 'memories';

export interface MemoryOwnerRow {
  id: string;
  created_by: string | null;
}

export interface MemoryPhotoRow {
  id: string;
  memory_id: string;
  uploaded_by: string | null;
  image_url: string | null;
}

export function canDeleteMemory(memory: MemoryOwnerRow, userId: string): boolean {
  return memory.created_by === userId;
}

export function canDeletePhoto(photo: MemoryPhotoRow, memory: MemoryOwnerRow, userId: string): boolean {
  return photo.memory_id === memory.id && (photo.uploaded_by === userId || memory.created_by === userId);
}

/**
 * Pfad einer Datei im Bucket aus ihrer öffentlichen Adresse
 * (`…/storage/v1/object/public/memories/<pfad>`); null für alles andere.
 * So löscht die Route nie eine Datei außerhalb des Buckets, auch wenn in
 * `image_url` eine fremde Adresse steht.
 */
export function memoryStoragePath(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  let pathname: string;
  try {
    pathname = new URL(imageUrl).pathname;
  } catch {
    return null;
  }
  const marker = `/storage/v1/object/public/${MEMORIES_BUCKET}/`;
  const at = pathname.indexOf(marker);
  if (at === -1) return null;
  let path: string;
  try {
    path = decodeURIComponent(pathname.slice(at + marker.length));
  } catch {
    return null;
  }
  if (!path || path.startsWith('/') || path.split('/').some(part => part === '' || part === '.' || part === '..')) {
    return null;
  }
  return path;
}

/** Pfade aller Fotos, ohne Dubletten und ohne Adressen außerhalb des Buckets. */
export function memoryStoragePaths(photos: Array<Pick<MemoryPhotoRow, 'image_url'>>): string[] {
  return [...new Set(photos.map(photo => memoryStoragePath(photo.image_url)).filter((path): path is string => path !== null))];
}
