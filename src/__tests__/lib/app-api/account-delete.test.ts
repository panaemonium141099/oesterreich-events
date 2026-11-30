import { describe, expect, it } from 'vitest';
import { planHandover, storageObjectOf } from '@/lib/app-api/account-delete';

const ME = 'me';

describe('planHandover', () => {
  it('Gruppe geht an das Mitglied, das am längsten dabei ist; ohne andere wird sie gelöscht', () => {
    const plan = planHandover({
      userId: ME,
      ownGroups: [
        { id: 'g1', created_by: ME, image_url: null },
        { id: 'g2', created_by: ME, image_url: 'https://api.example/storage/v1/object/public/group-images/g2/bild.jpg' },
      ],
      members: [
        { group_id: 'g1', user_id: ME, joined_at: '2026-01-01T00:00:00Z' },
        { group_id: 'g1', user_id: 'ben', joined_at: '2026-03-01T00:00:00Z' },
        { group_id: 'g1', user_id: 'anna', joined_at: '2026-02-01T00:00:00Z' },
        { group_id: 'g2', user_id: ME, joined_at: '2026-01-01T00:00:00Z' },
      ],
      ownMemories: [],
      photos: [],
    });
    expect(plan.groupsToTransfer).toEqual([{ groupId: 'g1', newOwner: 'anna' }]);
    expect(plan.groupsToDelete).toEqual(['g2']);
    expect(plan.files).toEqual([{ bucket: 'group-images', path: 'g2/bild.jpg' }]);
  });

  it('eigene Fotos weg; Album mit fremden Fotos wird übergeben, sonst gelöscht', () => {
    const plan = planHandover({
      userId: ME,
      ownGroups: [],
      members: [],
      ownMemories: [
        { id: 'm1', created_by: ME },
        { id: 'm2', created_by: ME },
      ],
      photos: [
        { id: 'p1', memory_id: 'm1', uploaded_by: ME, image_url: 'https://api.example/storage/v1/object/public/memories/m1/a.jpg' },
        { id: 'p2', memory_id: 'm1', uploaded_by: 'carla', image_url: null },
        { id: 'p3', memory_id: 'm2', uploaded_by: ME, image_url: null },
        { id: 'p4', memory_id: 'fremd', uploaded_by: ME, image_url: null },
      ],
    });
    expect(plan.photosToDelete).toEqual(['p1', 'p3', 'p4']);
    expect(plan.memoriesToTransfer).toEqual([{ memoryId: 'm1', newOwner: 'carla' }]);
    expect(plan.memoriesToDelete).toEqual(['m2']);
    expect(plan.files).toEqual([{ bucket: 'memories', path: 'm1/a.jpg' }]);
  });
});

describe('storageObjectOf', () => {
  it('liest Bucket und Pfad aus öffentlichen URLs, fremde URLs sind null', () => {
    expect(storageObjectOf('https://api.example/storage/v1/object/public/memories/x%20y/z.jpg?v=1')).toEqual({
      bucket: 'memories',
      path: 'x y/z.jpg',
    });
    expect(storageObjectOf('https://lh3.googleusercontent.com/a/abc')).toBeNull();
    expect(storageObjectOf(null)).toBeNull();
  });
});
