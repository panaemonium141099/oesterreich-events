import { describe, expect, it } from 'vitest';
import { countFriendsGoing } from '@/lib/app-api/feed-signals';

const EVENT = '0b6e1c2a-1111-4000-8000-000000000001';
const OTHER = '0b6e1c2a-2222-4000-8000-000000000002';

describe('countFriendsGoing', () => {
  it('zählt Freunde je Event einmal, auch über mehrere Gruppen; Fremde zählen nicht', () => {
    const groups = new Map([
      ['g1', EVENT],
      ['g2', EVENT],
      ['g3', OTHER],
    ]);
    const friends = new Set(['anna', 'ben']);
    const counts = countFriendsGoing(
      [
        { user_id: 'anna', group_id: 'g1' },
        { user_id: 'anna', group_id: 'g2' },
        { user_id: 'ben', group_id: 'g2' },
        { user_id: 'fremd', group_id: 'g3' },
      ],
      groups,
      friends,
    );
    expect(counts).toEqual(new Map([['0b6e1c2a1111', 2]]));
  });
});
