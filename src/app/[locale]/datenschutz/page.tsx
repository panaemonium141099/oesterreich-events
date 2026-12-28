{/* [Vom Anwalt prüfen lassen] */}

import { adsBuiltIn } from '@/lib/ads/ad-units';
import { AdConsentReset } from '@/components/Ads/AdConsentReset';
import Link from 'next/link';
import type { Metadata } from 'next';
import { deOnlyAlternates } from '@/lib/seo/canonical';
import { getSite } from '@/lib/site';
import { hasFeature } from '@/lib/site/features';
import { isGygWidgetEnabled } from '@/lib/affiliate/gyg-links';

const site = getSite();

export const revalidate = 86400; // ISR: revalidate every 24 hours

export const metadata: Metadata = {
  title: `Datenschutzerklärung | ${site.brand}`,
  description: 'Datenschutzerklärung und Informationen zur Verarbeitung personenbezogener Daten.',
  alternates: deOnlyAlternates('/datenschutz'),
};

export default function DatenschutzPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-3xl mx-auto px-6 py-16 md:py-24">
        {/* Back link */}
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-white/40 hover:text-white/70 transition-colors text-sm mb-12"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
          Zurück zur Startseite
        </Link>

        <h1 className="text-3xl md:text-4xl font-bold mb-8">Datenschutzerklärung</h1>

        <div className="space-y-8 text-white/70 leading-relaxed">
          {/* 1. Verantwortlicher */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">1. Verantwortlicher</h2>
            <p>
              Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO) ist:
            </p>
            <p className="mt-2">
              Jonathan Glatz<br />
              Kreuzgasse 7<br />
              7061 Trausdorf an der Wulka<br />
              Österreich
            </p>
            <p className="mt-2">
              E-Mail:{' '}
              <a href="mailto:office@lasstreffen.at" className="text-white/90 underline underline-offset-2 hover:text-white transition-colors">
                office@lasstreffen.at
              </a>
            </p>
          </section>

          {/* 2. Welche Daten wir erheben */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">2. Welche Daten wir erheben</h2>
            <p>Im Rahmen der Nutzung unserer Plattform können folgende personenbezogene Daten erhoben werden:</p>
            <ul className="list-disc list-inside mt-3 space-y-1.5">
              <li><span className="text-white/90">Kontodaten:</span> Name (Vor- und Nachname), E-Mail-Adresse, Passwort (verschlüsselt)</li>
              <li><span className="text-white/90">Profildaten:</span> Geburtsdatum, Telefonnummer, Adresse (Straße, PLZ, Ort, Land)</li>
              <li><span className="text-white/90">Standortdaten:</span> Ungefährer Standort (nur bei ausdrücklicher Zustimmung, zur Anzeige nahegelegener Events). Bei Konten, die vor September 2026 genutzt wurden, kann zusätzlich ein aus der IP-Adresse abgeleiteter ungefährer Ort gespeichert sein.</li>
              <li><span className="text-white/90">Nutzungsdaten:</span> Aufgerufene Seiten, Interaktionen mit Events, Suchbegriffe, Zeitpunkt und Dauer des Zugriffs</li>
              {hasFeature('social') && (
              <li><span className="text-white/90">Social-Features:</span> Erstellte Beiträge, Kommentare, Likes, Event-Teilnahmen</li>
              )}
              <li><span className="text-white/90">Technische Daten:</span> IP-Adresse, Browserkennung (Browser, Betriebssystem, Gerätetyp), Land des Zugriffs</li>
            </ul>
          </section>

          {/* 3. Rechtsgrundlage */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">3. Rechtsgrundlage der Verarbeitung</h2>
            <p>Die Verarbeitung Ihrer personenbezogenen Daten erfolgt auf Grundlage folgender Rechtsgrundlagen gemäß Art. 6 Abs. 1 DSGVO:</p>
            <ul className="list-disc list-inside mt-3 space-y-1.5">
              <li><span className="text-white/90">Einwilligung (Art. 6 Abs. 1 lit. a DSGVO):</span> Für die Verarbeitung von Standortdaten, Newsletter-Versand und optionale Verknüpfungen mit Drittdiensten (z.B. Spotify).</li>
              <li><span className="text-white/90">Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO):</span> Für die Bereitstellung des Benutzerkontos, der Plattformfunktionen und der Event-Entdeckung.</li>
              <li><span className="text-white/90">Berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO):</span> Für die Analyse zur Verbesserung unseres Dienstes, Betrugsprävention und technische Sicherheit.</li>
            </ul>
          </section>

          {/* 4. Zweck der Datenverarbeitung */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">4. Zweck der Datenverarbeitung</h2>
            <p>Wir verarbeiten Ihre Daten zu folgenden Zwecken:</p>
            <ul className="list-disc list-inside mt-3 space-y-1.5">
              <li>Bereitstellung und Verwaltung Ihres Benutzerkontos</li>
              <li>Anzeige und Empfehlung relevanter Events basierend auf Ihren Interessen und Ihrem Standort</li>
              {hasFeature('social') && (
              <li>Ermöglichung sozialer Features (Beiträge, Kommentare, Likes, Event-Teilnahmen)</li>
              )}
              <li>Verbesserung und Weiterentwicklung der Plattform durch eigene Nutzungsanalysen (siehe Abschnitt 5)</li>
              <li>Versand von Event-Empfehlungen und Neuigkeiten per E-Mail (nur bei ausdrücklicher Zustimmung)</li>
              <li>Gewährleistung der technischen Sicherheit und Stabilität</li>
            </ul>
          </section>

          {/* 5. Cookies und Tracking */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">5. Cookies und Tracking</h2>
            <p>Unsere Website verwendet folgende Arten von Cookies:</p>
            <ul className="list-disc list-inside mt-3 space-y-1.5">
              <li><span className="text-white/90">Notwendige Cookies:</span> Erforderlich für die Grundfunktionalität der Website (Session-Verwaltung, Authentifizierung) und den Schutz vor automatisierten Zugriffen (Cloudflare, siehe Abschnitt 6). Diese Cookies können nicht deaktiviert werden.</li>
              {adsBuiltIn() && (
              <li><span className="text-white/90">Werbe-Cookies (nur mit Ihrer Einwilligung):</span> Wir binden Anzeigen über Google AdSense ein. Dabei können Cookies und ähnliche Technologien eingesetzt werden, um Anzeigen auszuliefern, deren Leistung zu messen und Missbrauch zu verhindern.</li>
              )}
            </ul>
            {adsBuiltIn() && (<>
            <p className="mt-3">
              Werbe-Cookies werden <strong>ausschließlich nach Ihrer ausdrücklichen
              Einwilligung</strong> gesetzt. Bevor zum ersten Mal eine Anzeige erscheint,
              erhalten Sie dafür einen Einwilligungsdialog; ohne Zustimmung werden keine personalisierten Anzeigen
              ausgespielt und keine Werbe-Cookies gespeichert. Rechtsgrundlage ist Ihre
              Einwilligung (Art. 6 Abs. 1 lit. a DSGVO, § 165 Abs. 3 TKG 2021). Sie können
              Ihre Einwilligung jederzeit mit Wirkung für die Zukunft widerrufen. Die
              Schaltfläche löscht die Werbe-Cookies unserer Domain in diesem Browser, vor der
              nächsten Anzeige fragt der Dialog erneut. Cookies auf Domains von Google löschen Sie
              in Ihren Browsereinstellungen.
            </p>
            <AdConsentReset />
            <p className="mt-3">
              Anbieter ist Google Ireland Limited, Gordon House, Barrow Street, Dublin 4,
              Irland. Dabei können Daten auch in die USA übermittelt werden; Google stützt
              sich hierfür auf das EU-US Data Privacy Framework sowie
              Standardvertragsklauseln. Weitere Informationen finden Sie in den{' '}
              <a
                href="https://policies.google.com/technologies/ads"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-white/30 underline-offset-2 hover:text-white"
              >
                Hinweisen von Google zu Werbung
              </a>. Ihre Anzeigeneinstellungen können Sie unter{' '}
              <a
                href="https://adssettings.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-white/30 underline-offset-2 hover:text-white"
              >
                adssettings.google.com
              </a>{' '}anpassen.
            </p>
            <p className="mt-3">
              Vor jeder Anzeige prüft unser Server, ob dieser Seitenaufruf für Werbung
              infrage kommt, und erfasst danach, ob eine Anzeigenfläche geladen, gefüllt oder
              leer war. So erkennen wir technische Fehler und automatisierte Zugriffe
              (berechtigtes Interesse, Art. 6 Abs. 1 lit. f DSGVO). Klicks auf Anzeigen
              erfassen wir nicht. Diese Messung enthält die Seite und die
              verweisende Seite, eine zufällige Sitzungsnummer, einen
              Hash der IP-Adresse, Browserkennung, Land, Ihren Einwilligungsstand und, wenn Sie
              angemeldet sind, Ihr Konto. Wir löschen sie nach 90 Tagen; Tagessummen ohne
              Bezug zu einer Person bleiben rund drei Jahre. Zusätzlich zählen wir die
              Anzeigen je IP-Adresse eine Stunde lang im Arbeitsspeicher und löschen den Zähler danach. Ist ein Konto oder Gerät werbefrei geschaltet, merkt sich das ein
              notwendiges Cookie (lt_werbefrei, bis zu 400 Tage). Es enthält nur das
              Ausstellungsdatum und eine Prüfsumme.
            </p>
            </>)}
            <p className="mt-3">
              Die Reichweite messen wir mit einer eigenen Statistik ohne Cookies und ohne
              Dienst eines anderen Anbieters. Sie läuft auf unserem Server und erfasst die
              aufgerufene und die verweisende Seite, Interaktionen wie Klicks auf Ticketlinks,
              Zeitpunkt, Browserkennung, das Land des Zugriffs und eine zufällige
              Sitzungsnummer. Die Sitzungsnummer liegt im Sitzungsspeicher Ihres Browsers und
              verschwindet, wenn Sie den Tab schließen. Ihre IP-Adresse speichern wir in dieser
              Statistik nicht, sondern nur einen daraus mit einem geheimen Schlüssel berechneten
              Wert. Er zeigt uns, ob Aufrufe von derselben Adresse kommen, und hilft beim Erkennen
              automatisierter Zugriffe. Sind Sie angemeldet, ist die Statistik Ihrem Konto
              zugeordnet. Rechtsgrundlage ist unser berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO).
              Die Speicherdauer steht in Abschnitt 8.
            </p>
            <p className="mt-3">
              Sie können Cookies jederzeit in Ihren Browsereinstellungen verwalten oder löschen.
            </p>
          </section>

          {hasFeature('newsletter') && (<>
          {/* Newsletter */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">Event-Newsletter</h2>
            <p>
              Sie können unseren wöchentlichen Event-Newsletter abonnieren, auch ohne
              Benutzerkonto. Dabei speichern wir Ihre E-Mail-Adresse und die gewählte
              Region. Die Anmeldung erfolgt im Double-Opt-in-Verfahren: Der Versand
              beginnt erst, nachdem Sie die Anmeldung über den Bestätigungslink in
              der zugesandten E-Mail bestätigt haben. Rechtsgrundlage ist Ihre
              Einwilligung (Art. 6 Abs. 1 lit. a DSGVO).
            </p>
            <p className="mt-3">
              Jede Newsletter-E-Mail enthält einen Abmeldelink, über den Sie Ihre
              Einwilligung jederzeit mit Wirkung für die Zukunft widerrufen können.
              Für den Versand nutzen wir den Dienstleister Brevo (siehe Abschnitt 6).
            </p>
          </section>

          {/* Event-Erinnerungen ohne Konto */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">Event-Erinnerungen per E-Mail</h2>
            <p>
              Sie können sich zu einzelnen Veranstaltungen per E-Mail erinnern
              lassen, auch ohne Benutzerkonto. Dabei speichern wir Ihre
              E-Mail-Adresse und die jeweilige Veranstaltung. Die Anmeldung
              erfolgt im Double-Opt-in-Verfahren; erinnert wird ausschließlich
              zu der gewählten Veranstaltung (zwei Tage vorher sowie am
              Veranstaltungstag). Rechtsgrundlage ist Ihre Einwilligung
              (Art. 6 Abs. 1 lit. a DSGVO).
            </p>
            <p className="mt-3">
              Jede Erinnerungs-E-Mail enthält einen Abmeldelink. Für den Versand
              nutzen wir den Dienstleister Brevo (siehe Abschnitt 6).
            </p>
          </section>
          </>)}

          {/* 6. Drittanbieter */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">6. Drittanbieter und Auftragsverarbeiter</h2>
            <p>Zur Bereitstellung unserer Dienste setzen wir folgende Drittanbieter ein:</p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Hetzner (Server)</h3>
            <p>
              Website, Datenbank, Benutzerkonten, hochgeladene Bilder und unser E-Mail-Postfach
              betreiben wir selbst auf einem gemieteten Server in Helsinki, Finnland (EU). Für
              Datenbank und Anmeldung nutzen wir die Software Supabase auf diesem Server; an
              das Unternehmen Supabase werden dabei keine Daten übermittelt.
              Anbieter des Servers: Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Deutschland.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Cloudflare (Auslieferung und Schutz der Website)</h3>
            <p>
              Aufrufe unserer Website laufen über das Netzwerk von Cloudflare. Es wehrt Angriffe
              und automatisierte Zugriffe ab und liefert Bilder und andere feste Dateien aus einem
              Zwischenspeicher. Cloudflare verarbeitet dabei Ihre IP-Adresse, die aufgerufene Adresse
              und technische Angaben Ihres Browsers und teilt uns das Land des Zugriffs mit. Zur
              Unterscheidung von Menschen und Programmen kann Cloudflare eine Prüfung anzeigen und
              dafür ein notwendiges Cookie setzen.
              Anbieter: Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA. Eine
              Übermittlung in die USA ist möglich; Cloudflare ist nach eigenen Angaben unter dem
              EU-US Data Privacy Framework zertifiziert.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Brevo (E-Mail-Versand)</h3>
            <p>
              Für den Versand unserer E-Mails (Anmeldung und Bestätigung, Benachrichtigungen
              {hasFeature('newsletter') ? ', Newsletter' : ''} und Antworten auf Anfragen) verwenden
              wir Brevo. Dabei werden E-Mail-Adresse und Versanddaten verarbeitet.
              Anbieter: Sendinblue GmbH (Brevo), Köpenicker Str. 126, 10179 Berlin,
              Deutschland. Es besteht ein Auftragsverarbeitungsvertrag; die
              Verarbeitung erfolgt innerhalb der EU.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Mapbox (Kartendienst)</h3>
            <p>
              Für die Darstellung der interaktiven Karte verwenden wir Mapbox. Dabei können technische Daten
              (IP-Adresse, Standortdaten bei Nutzung) an Mapbox übertragen werden.
              Anbieter: Mapbox Inc., USA. Die Datenübertragung erfolgt auf Basis von Standardvertragsklauseln
              gemäß Art. 46 Abs. 2 lit. c DSGVO.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Google OAuth (Anmeldung)</h3>
            <p>
              Wir bieten die Anmeldung über Google an. Dabei werden Ihr Name und Ihre E-Mail-Adresse von Google
              an uns übermittelt. Anbieter: Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irland.
              Weitere Informationen finden Sie in der Datenschutzerklärung von Google.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Spotify (optionale Verknüpfung)</h3>
            <p>
              Sie haben die Möglichkeit, Ihr Spotify-Konto mit {site.brand} zu verknüpfen, um
              musikbezogene Empfehlungen zu erhalten. Diese Verknüpfung ist freiwillig und kann jederzeit
              in den Kontoeinstellungen widerrufen werden.
              Anbieter: Spotify AB, Schweden.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">OpenAI und Google Gemini (Smart-Suche)</h3>
            <p>
              Wenn Sie die Smart-Suche verwenden, senden wir den eingegebenen Suchtext an einen
              KI-Dienst, der ihn in Suchfilter übersetzt. Das ist OpenAI, bei einem Ausfall
              Google (Gemini). Ihren Namen, Ihr Konto und Ihre IP-Adresse übermitteln wir dabei
              nicht. Bitte geben Sie in die Suche keine persönlichen Angaben ein. Eine Verarbeitung
              in den USA ist möglich.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Open-Meteo (Wetter)</h3>
            <p>
              Für die Wetteranzeige auf der Startseite ruft Ihr Browser Daten bei Open-Meteo ab.
              Dabei werden Ihre IP-Adresse und die Koordinaten des angezeigten Orts übertragen. Haben
              Sie Ihren Standort freigegeben, ist das Ihr auf rund einen Kilometer gerundeter Standort,
              sonst {site.weatherPlace.name}.
              Anbieter: OpenMeteo GmbH, Hintere Schilligmatte 6, 6463 Bürglen (UR), Schweiz.
            </p>

            {hasFeature('social') && (<>
            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">OpenStreetMap (Ortssuche beim Planen)</h3>
            <p>
              Geben Sie beim Erstellen eines Plans einen Ort ein, fragt Ihr Browser passende
              Vorschläge beim Dienst Nominatim ab. Übertragen werden Ihre IP-Adresse und der
              eingegebene Text. Anbieter: OpenStreetMap Foundation, St John&rsquo;s Innovation Centre,
              Cowley Road, Cambridge, CB4 0WS, Vereinigtes Königreich.
            </p>
            </>)}

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Bilder der Veranstalter und Quellen</h3>
            <p>
              Einen Teil der Veranstaltungsbilder lädt Ihr Browser direkt von den Servern der
              Veranstalter, Tourismusverbände oder Ticketanbieter, von denen die Veranstaltung stammt. Diese
              erhalten dabei Ihre IP-Adresse und technische Angaben Ihres Browsers. Woher eine
              Veranstaltung stammt, steht auf ihrer Seite.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Push-Mitteilungen</h3>
            <p>
              Erlauben Sie Mitteilungen im Browser oder in der App, stellt sie der Push-Dienst Ihres
              Browser- oder Geräteherstellers zu, bei der App zusätzlich über den Dienst Expo. Sie
              können Mitteilungen jederzeit in den Einstellungen Ihres Geräts abschalten.
            </p>

            <h3 className="text-base font-medium text-white/90 mt-4 mb-2">Partnerlinks</h3>
            <p>
              Manche Links führen zu Partnern, von denen wir eine Provision erhalten, wenn Sie dort
              kaufen oder buchen. Das sind Ticketlinks zu Eventim und oeticket (CTS Eventim),
              Links zu Touren bei GetYourGuide und Links zu Unterkünften bei Booking.com über das
              Netzwerk CJ Affiliate. Beim Klick übermittelt der Link unsere Partnerkennung und
              teils die Stelle auf unserer Website, an der er steht, aber weder Ihren Namen noch Ihr
              Konto. Der Partner und das Netzwerk können danach eigene Cookies setzen, um die
              Vermittlung zuzuordnen. Dafür gelten deren Datenschutzerklärungen. Kauf und Buchung
              laufen vollständig beim Partner. Wir zählen den Klick in unserer eigenen Statistik.
              Rechtsgrundlage ist unser berechtigtes Interesse an der Finanzierung der Plattform
              (Art. 6 Abs. 1 lit. f DSGVO).
            </p>
            {isGygWidgetEnabled() && (
            <p className="mt-3">
              Auf einzelnen Seiten zu Orten und Veranstaltungen und in Artikeln binden wir Angebote von
              GetYourGuide als Fenster ein. Kommt es in Ihr Blickfeld, lädt Ihr Browser Inhalte direkt
              von GetYourGuide. Dabei wird Ihre IP-Adresse übertragen, und GetYourGuide kann Cookies setzen.
            </p>
            )}
          </section>

          {/* 7. Datenweitergabe */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">7. Datenweitergabe an Dritte</h2>
            <p>
              Eine Weitergabe Ihrer personenbezogenen Daten an Dritte erfolgt nur, wenn dies zur
              Vertragserfüllung erforderlich ist, Sie ausdrücklich eingewilligt haben oder wir gesetzlich
              dazu verpflichtet sind. Eine Übermittlung in Drittländer außerhalb der EU/des EWR findet nur
              statt, wenn angemessene Garantien gemäß Art. 44 ff. DSGVO vorliegen.
            </p>
          </section>

          {/* 8. Speicherdauer */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">8. Speicherdauer</h2>
            <p>
              Ihre personenbezogenen Daten werden nur so lange gespeichert, wie es für die jeweiligen
              Verarbeitungszwecke erforderlich ist oder gesetzliche Aufbewahrungspflichten bestehen.
            </p>
            <ul className="list-disc list-inside mt-3 space-y-1.5">
              <li><span className="text-white/90">Kontodaten:</span> Bis zur Löschung Ihres Benutzerkontos</li>
              <li><span className="text-white/90">Nutzungsdaten:</span> 90 Tage, danach nur Tagessummen ohne Bezug zu einer Person</li>
              <li><span className="text-white/90">Technische Logs:</span> Maximal 90 Tage</li>
              <li><span className="text-white/90">Erstellte Inhalte:</span> Bis zur Löschung durch den Nutzer oder Kontolöschung</li>
            </ul>
            <p className="mt-3">
              Nach Löschung Ihres Kontos werden Ihre Daten innerhalb von 30 Tagen aus
              unseren Systemen entfernt, sofern keine gesetzlichen Aufbewahrungspflichten entgegenstehen.
              Einträge der Statistik verlieren mit der Löschung den Bezug zu Ihrem Konto und werden
              spätestens 90 Tage nach ihrer Entstehung gelöscht. Haben Sie Inhalte gemeldet oder
              wurden Ihre Inhalte gemeldet, bleibt die Meldung samt dem gemeldeten Inhalt ohne
              Verknüpfung mit Ihrem Konto erhalten.
            </p>
          </section>

          {/* 9. Betroffenenrechte */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">9. Ihre Rechte als betroffene Person</h2>
            <p>Gemäß der DSGVO stehen Ihnen folgende Rechte zu:</p>
            <ul className="list-disc list-inside mt-3 space-y-1.5">
              <li><span className="text-white/90">Auskunftsrecht (Art. 15 DSGVO):</span> Sie haben das Recht, Auskunft über die von uns gespeicherten personenbezogenen Daten zu verlangen.</li>
              <li><span className="text-white/90">Recht auf Berichtigung (Art. 16 DSGVO):</span> Sie können die Berichtigung unrichtiger oder die Vervollständigung unvollständiger Daten verlangen.</li>
              <li><span className="text-white/90">Recht auf Löschung (Art. 17 DSGVO):</span> Sie können die Löschung Ihrer gespeicherten personenbezogenen Daten verlangen, sofern keine gesetzlichen Aufbewahrungspflichten entgegenstehen.</li>
              <li><span className="text-white/90">Recht auf Einschränkung der Verarbeitung (Art. 18 DSGVO):</span> Sie können die Einschränkung der Verarbeitung Ihrer Daten verlangen.</li>
              <li><span className="text-white/90">Recht auf Datenportabilität (Art. 20 DSGVO):</span> Sie haben das Recht, Ihre Daten in einem strukturierten, gängigen und maschinenlesbaren Format zu erhalten.</li>
              <li><span className="text-white/90">Widerspruchsrecht (Art. 21 DSGVO):</span> Sie können der Verarbeitung Ihrer Daten jederzeit widersprechen, wenn die Verarbeitung auf berechtigtem Interesse basiert.</li>
              <li><span className="text-white/90">Recht auf Widerruf der Einwilligung (Art. 7 Abs. 3 DSGVO):</span> Eine erteilte Einwilligung können Sie jederzeit mit Wirkung für die Zukunft widerrufen.</li>
            </ul>
          </section>

          {/* 10. Beschwerderecht */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">10. Recht auf Beschwerde bei einer Aufsichtsbehörde</h2>
            <p>
              Wenn Sie der Ansicht sind, dass die Verarbeitung Ihrer personenbezogenen Daten gegen die DSGVO
              verstößt, haben Sie das Recht, Beschwerde bei einer Aufsichtsbehörde einzulegen. Die zuständige
              Aufsichtsbehörde in Österreich ist:
            </p>
            <p className="mt-3">
              Österreichische Datenschutzbehörde<br />
              Barichgasse 40-42<br />
              1030 Wien<br />
              Telefon: +43 1 52 152-0<br />
              E-Mail: dsb@dsb.gv.at<br />
              Website:{' '}
              <a
                href="https://www.dsb.gv.at"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/90 underline underline-offset-2 hover:text-white transition-colors"
              >
                www.dsb.gv.at
              </a>
            </p>
          </section>

          {/* 11. Kontakt */}
          <section>
            <h2 className="text-lg font-semibold text-white mb-3">11. Kontakt für Datenschutzanfragen</h2>
            <p>
              Bei Fragen zum Datenschutz oder zur Ausübung Ihrer Rechte wenden Sie sich bitte an:
            </p>
            <p className="mt-2">
              Jonathan Glatz<br />
              E-Mail:{' '}
              <a href="mailto:office@lasstreffen.at" className="text-white/90 underline underline-offset-2 hover:text-white transition-colors">
                office@lasstreffen.at
              </a>
            </p>
            <p className="mt-2">
              Wir werden Ihre Anfrage schnellstmöglich, spätestens jedoch innerhalb eines Monats, beantworten.
            </p>
          </section>

          {/* Last updated */}
          <p className="text-white/30 text-sm pt-8 border-t border-white/10">
            Zuletzt aktualisiert: 25. Dezember 2026
          </p>
        </div>
      </div>
    </div>
  );
}
