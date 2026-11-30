import { describe, expect, it } from 'vitest';
import { canDeleteMemory, canDeletePhoto, memoryStoragePath, memoryStoragePaths } from '@/lib/app-api/memories';

const album = { id: 'album', created_by: 'anna' };
const photo = { id: 'foto', memory_id: 'album', uploaded_by: 'ben', image_url: null };

describe('Fotoalben löschen: wer darf', () => {
  it('ein Album löscht nur, wer es angelegt hat', () => {
    expect(canDeleteMemory(album, 'anna')).toBe(true);
    expect(canDeleteMemory(album, 'ben')).toBe(false);
    expect(canDeleteMemory({ id: 'album', created_by: null }, 'anna')).toBe(false);
  });

  it('ein Foto löscht, wer es hochgeladen oder das Album angelegt hat', () => {
    expect(canDeletePhoto(photo, album, 'ben')).toBe(true);
    expect(canDeletePhoto(photo, album, 'anna')).toBe(true);
    expect(canDeletePhoto(photo, album, 'clara')).toBe(false);
  });

  it('ein Foto aus einem anderen Album löscht niemand über dieses Album', () => {
    expect(canDeletePhoto({ ...photo, memory_id: 'anderes' }, album, 'anna')).toBe(false);
    expect(canDeletePhoto({ ...photo, memory_id: 'anderes' }, album, 'ben')).toBe(false);
  });
});

describe('memoryStoragePath', () => {
  const base = 'https://api.example.test/storage/v1/object/public/memories/';

  it('liest den Pfad aus der öffentlichen Adresse', () => {
    expect(memoryStoragePath(`${base}user-1/album-1/1700000000000-abc123.jpg`)).toBe('user-1/album-1/1700000000000-abc123.jpg');
    expect(memoryStoragePath(`${base}user-1/mein%20foto.jpg?width=200`)).toBe('user-1/mein foto.jpg');
  });

  it('gibt für alles außerhalb des Buckets null zurück', () => {
    for (const url of [
      null,
      '',
      'kein-link',
      'https://api.example.test/storage/v1/object/public/event-images/x.jpg',
      'https://fremd.example/bild.jpg',
      base,
      `${base}../event-images/x.jpg`,
      `${base}a//b.jpg`,
      `${base}%E0%A4%A.jpg`,
    ]) {
      expect(memoryStoragePath(url), String(url)).toBeNull();
    }
  });

  it('sammelt Pfade ohne Dubletten und ohne fremde Adressen', () => {
    expect(
      memoryStoragePaths([
        { image_url: `${base}a/1.jpg` },
        { image_url: `${base}a/1.jpg` },
        { image_url: 'https://fremd.example/bild.jpg' },
        { image_url: null },
        { image_url: `${base}a/2.jpg` },
      ]),
    ).toEqual(['a/1.jpg', 'a/2.jpg']);
  });
});
