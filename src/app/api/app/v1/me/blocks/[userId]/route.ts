/**
 * DELETE /api/app/v1/me/blocks/{userId} — Blockierung aufheben. Eine
 * beendete Freundschaft kommt dabei nicht zurück.
 */
import { NextResponse } from 'next/server';
import { isEventId } from '@/lib/app-api/signals';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function DELETE(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!isEventId(userId)) return NextResponse.json({ error: 'userId (UUID) angeben' }, { status: 400, headers: NO_STORE });
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });
  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker_id', user.id)
    .eq('blocked_id', userId.toLowerCase());
  if (error) {
    console.error('[app-api] me/blocks DELETE:', error.message);
    return NextResponse.json({ error: 'Aufheben ist fehlgeschlagen.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
