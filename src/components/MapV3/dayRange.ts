import { DE_LOCALE } from '@/lib/site/intl';

const noon = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00Z`);

/** Zeitraum als Text: „26. Dez bis 2. Jän", „ab 26. Dezember", „bis 2. Jänner". */
export function dayRange(from: string | undefined, to: string | undefined, locale: string, month: 'short' | 'long'): string {
  const fmt = new Intl.DateTimeFormat(locale === 'de' ? DE_LOCALE : 'en-GB', { day: 'numeric', month, timeZone: 'UTC' });
  const [bis, ab] = locale === 'de' ? ['bis', 'ab'] : ['to', 'from'];
  const start = from && fmt.format(noon(from));
  const end = to && fmt.format(noon(to));
  if (start && end) return start === end ? start : `${start} ${bis} ${end}`;
  return start ? `${ab} ${start}` : end ? `${bis} ${end}` : '';
}
