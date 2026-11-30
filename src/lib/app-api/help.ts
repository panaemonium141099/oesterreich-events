/**
 * Hilfe der App (`GET /api/app/v1/help`) und Themen des Kontaktformulars
 * (`POST /api/app/v1/contact`). Die Antworten kommen vom Server, damit eine
 * Änderung ohne App-Update gilt. Jede Antwort beschreibt nur, was die API
 * tatsächlich tut (Stand 30.11.2026); ändert sich eine Regel, hier mitziehen.
 */
import { getSite, SITE_ORIGIN } from '@/lib/site';
import { REVIEW_WITHIN_HOURS } from './reports';
import { QUIET_FROM_HOUR, QUIET_UNTIL_HOUR } from '@/lib/push/rules';

export interface HelpItem {
  id: string;
  question: string;
  answerMarkdown: string;
}

export function helpItems(): HelpItem[] {
  const site = getSite();
  const link = (path: string, text: string) => `[${text}](${SITE_ORIGIN}${path})`;
  return [
    {
      id: 'quellen',
      question: 'Woher kommen die Events?',
      answerMarkdown: `${site.brand} sammelt Veranstaltungen aus öffentlichen Quellen: Kalender von Gemeinden, Tourismusregionen, Kulturhäusern und Ticketanbietern. Welche Quellen das sind und unter welcher Lizenz, steht unter ${link('/quellen', 'Datenquellen & Lizenzen')}.`,
    },
    {
      id: 'fehler',
      question: 'Ein Event stimmt nicht oder fehlt. Was tun?',
      answerMarkdown: 'Schreib uns über **Kontakt** mit dem Thema „Fehler bei einem Event“ und nenne das Event. Wir prüfen es und korrigieren es möglichst an der Quelle, damit der Fehler nicht wiederkommt. Veranstalter können ihre Events auch direkt bei uns eintragen lassen.',
    },
    {
      id: 'kosten',
      question: 'Kostet die App etwas?',
      answerMarkdown: `Nein, für Besucherinnen und Besucher ist ${site.brand} kostenlos. Tickets verkaufen wir nicht selbst: der Ticketlink führt zum Anbieter, dort kaufst du wie gewohnt.`,
    },
    {
      id: 'ort',
      question: 'Wie bestimmt die App, was „in deiner Nähe“ ist?',
      answerMarkdown: 'Aus deinem Standort, wenn du ihn freigibst, oder aus deinem Heimatort in den Einstellungen. Als Heimatort speichern wir nur die Gemeinde, nie den genauen Standort. Ist in der Nähe wenig los, erweitern wir den Umkreis schrittweise und sagen dir dazu, wie weit.',
    },
    {
      id: 'fuer-dich',
      question: 'Wie entsteht „Für dich“?',
      answerMarkdown: 'Aus Künstlern, denen du folgst, deinen Interessen, Events, die du gemerkt hast, und Zusagen deiner Freunde in gemeinsamen Gruppen. Unter jedem Event steht der Grund. Mit „Weniger davon“ blendest du ein Event aus. In den Einstellungen kannst du die Personalisierung abschalten oder zurücksetzen. Was du dir ansiehst und wie lange, werten wir nur aus, wenn du beim ersten Start zugestimmt hast; das kannst du jederzeit ändern.',
    },
    {
      id: 'mitteilungen',
      question: 'Wann bekomme ich Mitteilungen?',
      answerMarkdown: `Bei Erinnerungen an deine Pläne und gemerkten Events, neuen Terminen gefolgter Künstler und Neuem von Freunden und Gruppen. Zwischen ${QUIET_FROM_HOUR} und ${QUIET_UNTIL_HOUR} Uhr schicken wir nur Erinnerungen an deine Pläne, alles andere kommt um ${QUIET_UNTIL_HOUR} Uhr. Werbung schicken wir nie als Mitteilung. Abschalten kannst du sie in den Einstellungen.`,
    },
    {
      id: 'melden',
      question: 'Jemand belästigt mich. Was kann ich tun?',
      answerMarkdown: `Melde den Inhalt oder das Profil und blockiere die Person. Wir prüfen jede Meldung binnen ${REVIEW_WITHIN_HOURS} Stunden. Blockierte Personen können dir nichts mehr schicken und dich nicht in Gruppen aufnehmen; sie erfahren nicht, dass du sie blockiert hast.`,
    },
    {
      id: 'passwort',
      question: 'Ich habe mein Passwort vergessen.',
      answerMarkdown: 'Tipp bei der Anmeldung auf „Passwort vergessen“. Wir schicken dir einen sechsstelligen Code per E-Mail, mit dem du in der App ein neues Passwort festlegst. Der Code gilt eine Stunde.',
    },
    {
      id: 'konto-loeschen',
      question: 'Wie lösche ich mein Konto?',
      answerMarkdown: 'In den Einstellungen unter „Konto löschen“. Gelöscht werden dein Profil, deine Pläne, gemerkte Events, Nachrichten und Fotos. Gruppen und Alben, in denen noch andere sind, gehen an ein anderes Mitglied, damit deren Inhalte bleiben. Das lässt sich nicht rückgängig machen.',
    },
    {
      id: 'datenschutz',
      question: 'Was passiert mit meinen Daten?',
      answerMarkdown: `Das steht in der ${link('/datenschutz', 'Datenschutzerklärung')}. Fragen dazu beantworten wir über **Kontakt**.`,
    },
  ];
}

export const CONTACT_TOPICS = ['event_error', 'account', 'notifications', 'other'] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const TOPIC_LABELS: Record<ContactTopic, string> = {
  event_error: 'Fehler bei einem Event',
  account: 'Konto und Anmeldung',
  notifications: 'Mitteilungen',
  other: 'Anderes',
};

export const MAX_MESSAGE = 4000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface ContactRequest {
  topic: ContactTopic;
  message: string;
  email: string | null;
  device: string | null;
}

export function parseContact(body: unknown): ContactRequest | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'JSON-Objekt erwartet' };
  const b = body as Record<string, unknown>;
  if (typeof b.topic !== 'string' || !(CONTACT_TOPICS as readonly string[]).includes(b.topic)) {
    return { error: `topic: ${CONTACT_TOPICS.join(', ')}` };
  }
  const message = typeof b.message === 'string' ? b.message.trim() : '';
  if (message.length < 10) return { error: 'message: mindestens 10 Zeichen' };
  if (message.length > MAX_MESSAGE) return { error: `message: höchstens ${MAX_MESSAGE} Zeichen` };
  let email: string | null = null;
  if (b.email != null && b.email !== '') {
    if (typeof b.email !== 'string' || !EMAIL.test(b.email.trim()) || b.email.length > 200) return { error: 'email: ungültige Adresse' };
    email = b.email.trim();
  }
  const device = typeof b.device === 'string' ? b.device.trim().slice(0, 200) || null : null;
  return { topic: b.topic as ContactTopic, message, email, device };
}
