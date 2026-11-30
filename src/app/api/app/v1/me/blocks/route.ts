/**
 * GET  /api/app/v1/me/blocks             → `{ blocks: [{ userId, firstName, lastName, avatar, blockedAt }] }`
 * POST /api/app/v1/me/blocks `{ userId }` → Person blockieren (Regeln in `src/lib/app-api/blocks.ts`)
 *
 * Aufheben: `DELETE /api/app/v1/me/blocks/{userId}`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { blockUser } from '@/lib/app-api/blocks';
import { isEventId } from '@/lib/app-api/signals';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

type BlockRow = {
  blocked_id: string;
  created_at: string;
  profile: { first_name: string | null; last_name: string | null; avatar_url: string | null } | null;
};

async function signedIn() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
}

const unauthorized = () => NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

export async function GET() {
  const session = await signedIn();
  if (!session) return unauthorized();
  const { data, error } = await session.supabase
    .from('user_blocks')
    .select('blocked_id, created_at, profile:profiles!user_blocks_blocked_id_fkey(first_name, last_name, avatar_url)')
    .eq('blocker_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) {
    console.error('[app-api] me/blocks GET:', error.message);
    return NextResponse.json({ error: 'Die Liste ist gerade nicht verfügbar.' }, { status: 503, headers: NO_STORE });
  }
  const blocks = ((data ?? []) as unknown as BlockRow[]).map(r => ({
    userId: r.blocked_id,
    firstName: r.profile?.first_name ?? null,
    lastName: r.profile?.last_name ?? null,
    avatar: r.profile?.avatar_url ?? null,
    blockedAt: r.created_at,
  }));
  return NextResponse.json({ blocks }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const body = (await request.json().catch(() => null)) as { userId?: unknown } | null;
  const other = body?.userId;
  if (!isEventId(other)) return NextResponse.json({ error: 'userId (UUID) angeben' }, { status: 400, headers: NO_STORE });
  if (other.toLowerCase() === session.user.id) {
    return NextResponse.json({ error: 'Dich selbst kannst du nicht blockieren.' }, { status: 400, headers: NO_STORE });
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return NextResponse.json({ error: 'Blockieren ist gerade nicht möglich.' }, { status: 503, headers: NO_STORE });
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  const { error } = await blockUser(session.supabase, admin, session.user.id, other.toLowerCase());
  if (error) {
    // 23503: unbekannte Person (Fremdschlüssel auf profiles).
    const unknown = /23503|foreign key/i.test(error);
    console.error('[app-api] me/blocks POST:', error);
    return NextResponse.json(
      { error: unknown ? 'Unbekannte Person.' : 'Blockieren ist fehlgeschlagen.' },
      { status: unknown ? 404 : 503, headers: NO_STORE },
    );
  }
  return NextResponse.json({ ok: true, userId: other.toLowerCase() }, { status: 201, headers: NO_STORE });
}
