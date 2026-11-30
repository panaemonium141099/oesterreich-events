/**
 * GET /api/app/v1/help → `{ faq: [{ id, question, answerMarkdown }], contactTopics: [{ id, label }] }`
 *
 * Antworten und Themen in `src/lib/app-api/help.ts`.
 */
import { NextResponse } from 'next/server';
import { CONTACT_TOPICS, TOPIC_LABELS, helpItems } from '@/lib/app-api/help';

export async function GET() {
  return NextResponse.json(
    {
      faq: helpItems(),
      contactTopics: CONTACT_TOPICS.map(id => ({ id, label: TOPIC_LABELS[id] })),
    },
    { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=3600' } },
  );
}
