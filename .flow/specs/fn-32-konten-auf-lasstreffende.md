# Konten auf lasstreffen.de

## Goal & Context
lasstreffen.de läuft ohne Konten (Säule `account` aus). Der Betreiber will sie zum Start an haben (Entscheidung 12.12.2026): Anmelden, Profil, Events merken, Künstlern folgen. Die Prüfung vom 12.12.2026 zeigt: die Säule ist kein Schalter. Merken führt auf der Eventseite direkt in die Säule `social` (Pläne), Erinnerungen und Mails laufen nur für Österreich, und drei Fehler bestehen auf .de schon heute.

## Architecture & Data Models
Eine Datenbank, ein Auth-Server, zwei Seiten: ein Konto gilt auf beiden Seiten. Land eines gemerkten Events ergibt sich aus `events.country`. `profiles.country` wird vom Trigger aus `raw_user_meta_data->>'country'` gesetzt, sonst 'AT' (Migration 20260903150000): die Registrierung auf .de muss das Land mitgeben.

Befunde, je mit Fundstelle:
- Schon heute auf .de kaputt: Merken-Knopf öffnet `V4AnonSaveDialog`, dessen Formular `/api/event-reminder/subscribe` ruft (Säule newsletter, 404); `V4NotifyBox.tsx:74` ruft dieselbe Route; „Abend planen“ (`V4FreeBox`, `V4UnknownBox`, `V4DoorsaleBox`, `V4TicketBox`, `V4MobileStickyBar`) öffnet `V4PlanWizard` → `/api/plans` (social, 404); `V4LocaleSwitcher.tsx:77` bietet Englisch an (404).
- Profil-Menü `V4TopNavAuth.tsx:196-211`: `/feed`, `/groups`, `/admin` ohne Prüfung.
- Nach dem Merken: `derive-event-state.ts:60` → Zustand `inplan` → `V4InPlanBox` („Plan öffnen“, `/saved` = Plan-Arbeitsbereich, liest `/api/plans`).
- `/join/[code]` (Gruppen) und der Reiter Freunde in `/calendar` hängen an social, liegen aber unter account.
- `send-reminders/route.ts:130,142,344`: `.eq('events.country', SITE_COUNTRY)`, Cron läuft nur im AT-Container → keine Erinnerung für gemerkte DE-Events; Links fest auf lasstreffen.at (`:359,373`) bzw. `osterreich.events` (`:215`). Muster für Links je Land: `alertSite` in `artist-matching.ts:828`.
- `lifecycle-emails/route.ts:91-104` liest alle Profile ohne Seite: ein DE-Nutzer bekäme AT-Events mit Österreich-Betreff.
- Willkommensmail `src/emails/welcome.tsx:55,64,76,101,135`: Österreich-Texte, bewirbt Gruppenchats.
- Registrierung: Newsletter-Checkbox (`register/page.tsx:337`, `complete-profile/page.tsx:266`) ohne Leser; Platzhalter in `messages/de.json` Namespace `Auth` (`:885,914,943,945,947`) ohne Überlagerung; Marke fest in `auth/layout.tsx:58`.
- Telefon: `NotificationPreferences.tsx:191` stellt Nummern ohne `+` ein `+43` voran; „Bevorzugte Stadt“ und Studenten-Schalter in `NotificationSettings.tsx` sind österreichisch.
- Login-Rücksprung: `require-user.ts:91` schickt `returnTo`, `V4AnonSaveDialog.tsx:103` schickt `next`, `auth/login/page.tsx:26` liest nur `redirect` (beide Seiten).
- Auth-Server: `GOTRUE_URI_ALLOW_LIST` in `/opt/supabase/docker-compose.override.yml` muss `https://lasstreffen.de/**` und die Vorschau führen (nicht geprüft, steht nicht im Repo). OAuth-Rücksprung nutzt `NEXT_PUBLIC_SITE_URL` (`auth-context.tsx:87`), auf der Vorschau also die .de-Domain. Spotify-App braucht die `redirect_uri` von .de.

## API Contracts
Keine neuen Routen. `send-reminders` rechnet für jedes Land mit Seite (`SITES`), Link und Marke aus dem Land des Events. Registrierung übergibt `country: SITE_COUNTRY` in den Metadaten.

## Edge Cases & Constraints
- Für lasstreffen.at wertgleich (`seo-vergleich.ts`), Erinnerungen und Mails für AT unverändert.
- Crons laufen nur gegen Port 3000: nichts doppelt senden.
- Mitteilungen ohne Event (Gruppen, Feed) dürfen auf .de nicht auf 404 führen.
- `SITE_COUNTRY=DE`-Wächter in tests.yml; `site-features.test.ts:116` erwartet die sichtbare Navigation.

## Acceptance Criteria
- [ ] Auf .de: Registrieren (E-Mail), Anmelden (E-Mail, Google), Passwort zurücksetzen, Abmelden; Rücksprung auf die Seite, von der man kam
- [ ] Merken auf der Eventseite ohne Fehler, gemerkte Events unter /gemerkt, kein Link auf eine abgeschaltete Säule
- [ ] Künstlern folgen auf /artists und der Startseite
- [ ] Erinnerung für ein gemerktes DE-Event mit Link auf lasstreffen.de
- [ ] Keine Lifecycle-Mail mit AT-Inhalten an Nutzer von .de
- [ ] Willkommensmail und Auth-Seiten ohne Österreich-Texte auf .de
- [ ] .at: SEO-Vergleich ohne Abweichung, volle Suite grün

## Boundaries
Pläne, Gruppen, Feed, Freunde, Memories (Säule social) und Newsletter bleiben auf .de aus, außer der Betreiber entscheidet anders. Keine getrennten Konten je Seite.

## Decision Context
Ohne social, weil die Social-Funktionen laut Masterplan §8.6 eingefroren sind und Gruppen/Feed auf .de leer wären. Offen: ob „Abend planen“ (Pläne) auf .de mitkommen soll; ohne sie zeigt die Eventseite nach dem Merken den normalen Zustand statt „In deinem Plan“.
