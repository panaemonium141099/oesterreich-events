import type { FestivalPost } from './types';
// fn-24: Saison-Seiten (SAISON_KALENDER, frist-getrieben)
import { post as langeNachtDerMuseen } from './posts/lange-nacht-der-museen';
import { post as halloweenOesterreich } from './posts/halloween-oesterreich';
import { post as nationalfeiertagOesterreich } from './posts/nationalfeiertag-oesterreich';
// fn-21: Rubrik "Übernachten" — kuratierte Unterkunfts-Artikel
import { post as besondereUnterkuenfteBurgenland } from './posts/besondere-unterkuenfte-burgenland';
import { post as aussergewoehnlichUebernachtenOesterreich } from './posts/aussergewoehnlich-uebernachten-oesterreich';
import { post as novaRock } from './posts/nova-rock-2026';
import { post as donauinselfest } from './posts/donauinselfest-2026';
import { post as frequency } from './posts/frequency-festival-2026';
import { post as wienChristkindlmarkt } from './posts/wien-christkindlmarkt';
import { post as wienerSilvesterpfad } from './posts/wiener-silvesterpfad';
import { post as wienerOpernball } from './posts/wiener-opernball';
import { post as wienerNeujahrskonzert } from './posts/wiener-neujahrskonzert';
import { post as wienerFestwochen } from './posts/wiener-festwochen';
import { post as viennaCityMarathon } from './posts/vienna-city-marathon';
import { post as wienerRegenbogenparade } from './posts/wiener-regenbogenparade';
import { post as kaiserWiesn } from './posts/kaiser-wiesn';
import { post as wienerGenussfestival } from './posts/wiener-genussfestival';
import { post as viennale } from './posts/viennale';
import { post as salzburgerFestspiele } from './posts/salzburger-festspiele';
import { post as salzburgerChristkindlmarkt } from './posts/salzburger-christkindlmarkt';
import { post as salzburgJazzAndTheCity } from './posts/salzburg-jazz-and-the-city';
import { post as salzburgerDult } from './posts/salzburger-dult';
import { post as hahnenkammRennenKitzbuehel } from './posts/hahnenkamm-rennen-kitzbuehel';
import { post as innsbruckFestwochenAlteMusik } from './posts/innsbruck-festwochen-alte-musik';
import { post as innsbruckChristkindlmarkt } from './posts/innsbruck-christkindlmarkt';
import { post as tirolerVolksschauspielesTelfs } from './posts/tiroler-volksschauspiele-telfs';
import { post as snowbombingMayrhofen } from './posts/snowbombing-mayrhofen';
import { post as europaeischesForumAlpbach } from './posts/europaeisches-forum-alpbach';
import { post as linzPflasterspektakel } from './posts/linz-pflasterspektakel';
import { post as linzerKlangwolke } from './posts/linzer-klangwolke';
import { post as linzerChristkindlmarkt } from './posts/linzer-christkindlmarkt';
import { post as arsElectronicaFestival } from './posts/ars-electronica-festival';
import { post as steyrStadtfest } from './posts/steyr-stadtfest';
import { post as bregenzFestspiele } from './posts/bregenz-festspiele';
import { post as bregenzerFruehling } from './posts/bregenzer-fruehling';
import { post as montafonerSommertage } from './posts/montafoner-sommertage';
import { post as feldkirchFestival } from './posts/feldkirch-festival';
import { post as lustenauMartinimarkt } from './posts/lustenauer-martinimarkt';
import { post as styriarteGraz } from './posts/styriarte-graz';
import { post as grazerAufsteirern } from './posts/grazer-aufsteirern';
import { post as grazerChristkindlmarkt } from './posts/grazer-christkindlmarkt';
import { post as klagenfurterStadtfest } from './posts/klagenfurter-stadtfest';
import { post as ironmanAustriaKlagenfurt } from './posts/ironman-austria-klagenfurt';
import { post as villacherFasching } from './posts/villacher-fasching';
import { post as woertherseeBeachvolleyball } from './posts/woerthersee-beachvolleyball';
import { post as carinthianSummerOssiach } from './posts/carinthian-summer-ossiach';
import { post as murauStadtfest } from './posts/murau-stadtfest';
import { post as woertherseeRegatta } from './posts/woerthersee-regatta';
import { post as grafeneggFestival } from './posts/grafenegg-festival';
import { post as leharFestivalBadIschl } from './posts/lehar-festival-bad-ischl';
import { post as esterhazKonzerte } from './posts/esterhazy-konzerte';
import { post as pannoniaFields } from './posts/pannonia-fields';
import { post as seefestspieleMoerbisch } from './posts/seefestspiele-moerbisch';
import { post as wiesenFest } from './posts/wiesen-fest';
import { post as lichterfestMelk } from './posts/lichterfest-melk';
import { post as retzWeinlesefest } from './posts/retz-weinlesefest';
import { post as linzMarathon } from './posts/linz-marathon';
import { post as electricLove } from './posts/electric-love-festival-2026';
import { post as poolbarFestival } from './posts/poolbar-festival-2026';
import { post as impulsTanz } from './posts/impulstanz-2026';
import { post as narzissenfest } from './posts/narzissenfest-2026';
import { post as sommernachtskonzert } from './posts/sommernachtskonzert-schoenbrunn-2026';
import { post as musikfestivalSteyr } from './posts/musikfestival-steyr-2026';
import { post as glattUndVerkehrt } from './posts/glatt-und-verkehrt-2026';
import { post as jazzfestWien } from './posts/jazzfest-wien-2026';
import { post as schlosspieleKobersdorf } from './posts/schlossspiele-kobersdorf-2026';
import { post as tirolerFestspiele } from './posts/tiroler-festspiele-erl-2026';
import { post as festDerFreude } from './posts/fest-der-freude-2026';
import { post as spitzerMarillenkirtag } from './posts/spitzer-marillenkirtag-2026';
// Autowriter-Posts (fn-19) — Marker NICHT entfernen, das Script fuegt hier ein:
import { post as theUmbilicalBrothersSpeedmouse25thAnniversaryTour2026 } from './posts/the-umbilical-brothers-speedmouse-25th-anniversary-tour-2026';
import { post as finkEuropeTour20262026 } from './posts/fink-europe-tour-2026-2026';
import { post as sophiaOderDasEndeDerHumanisten2026 } from './posts/sophia-oder-das-ende-der-humanisten-2026';
import { post as angeloKelly2026 } from './posts/angelo-kelly-2026';
import { post as circusRoncalli2026 } from './posts/circus-roncalli-2026';
import { post as lumpazivagabundusNestroyIm34Takt2026 } from './posts/lumpazivagabundus-nestroy-im-3-4-takt-2026';
import { post as soundingIslandsOliverMallyPeterSchneider2026 } from './posts/sounding-islands-oliver-mally-peter-schneider-2026';
import { post as altstadtRundgangDeutsch2026 } from './posts/altstadt-rundgang-deutsch-2026';
import { post as imperialGalaConcert2026 } from './posts/imperial-gala-concert-2026';
import { post as disneySArielleDieMeerjungfrau2026 } from './posts/disney-s-arielle-die-meerjungfrau-2026';
import { post as sonosCliq2026 } from './posts/sonos-cliq-2026';
import { post as uebernachtenGrazKonzertbesucher } from './posts/uebernachten-graz-konzertbesucher';
import { post as dieMusikVonHarryPotterDasKonzert2026 } from './posts/die-musik-von-harry-potter-das-konzert-2026';
import { post as peterCorneliusBandZeitlos2026 } from './posts/peter-cornelius-band-zeitlos-2026';
import { post as mariaTheresiaDasMusical2026 } from './posts/maria-theresia-das-musical-2026';
import { post as subwayToSally2026 } from './posts/subway-to-sally-2026';
import { post as klassischeKonzerteHausDerMusik2026 } from './posts/klassische-konzerte-haus-der-musik-2026';
import { post as vivaldiVierJahreszeitenKonzert2026 } from './posts/vivaldi-vier-jahreszeiten-konzert-2026';
import { post as wienerMozartKonzertMusikverein2026 } from './posts/wiener-mozart-konzert-musikverein-2026';
import { post as eltonJohnBillyJoelTribute2026 } from './posts/elton-john-billy-joel-tribute-2026';
import { post as blackSeaDahu2026 } from './posts/black-sea-dahu-2026';
import { post as mcYankooLive2026 } from './posts/mc-yankoo-live-2026';
import { post as uebernachtenWienGuenstig } from './posts/uebernachten-wien-guenstig';
import { post as theDarkTenor2026 } from './posts/the-dark-tenor-2026';
import { post as freddieMercuryOperaShow2026 } from './posts/freddie-mercury-opera-show-2026';
import { post as scienceBustersForKids2026 } from './posts/science-busters-for-kids-2026';
import { post as mariaUndDieFledermaus2026 } from './posts/maria-und-die-fledermaus-2026';
import { post as konzerteInDerMinoritenkircheGrandeMusica2026 } from './posts/konzerte-in-der-minoritenkirche-grande-musica-2026';
import { post as viennaDeathfest20262026 } from './posts/vienna-deathfest-2026-2026';
import { post as rockPubRevivalFestivalVol12026 } from './posts/rock-pub-revival-festival-vol-1-2026';
import { post as zipfZapfFest2026 } from './posts/zipf-zapf-fest-2026';
import { post as marinAlsopHorizonteBenefizkonzert2026 } from './posts/marin-alsop-horizonte-benefizkonzert-2026';
import { post as pavelShalmanBokiRadenkovicElectricRoseKlezmoreFestiva2026 } from './posts/pavel-shalman-boki-radenkovic-electric-rose-klezmore-festiva-2026';
import { post as tomWalekDerOe3MicromannLive2026 } from './posts/tom-walek-der-oe3-micromann-live-2026';
import { post as konzerteInDerPeterskircheWien2026 } from './posts/konzerte-in-der-peterskirche-wien-2026';
import { post as designDistrictLivingLifestyleMesse2026 } from './posts/design-district-living-lifestyle-messe-2026';
import { post as againstTheCurrent2026 } from './posts/against-the-current-2026';
import { post as neilDiamondMoments2026 } from './posts/neil-diamond-moments-2026';
import { post as derDienerZweierHerren2026 } from './posts/der-diener-zweier-herren-2026';
import { post as steamingSatellites2026 } from './posts/steaming-satellites-2026';
import { post as uebernachtenSalzburgFestspielzeit } from './posts/uebernachten-salzburg-festspielzeit';
import { post as kreiskyAdieuUnsterblichkeitRosentalRozFestival2026 } from './posts/kreisky-adieu-unsterblichkeit-rosental-roz-festival-2026';
import { post as robertStadloberRosentalRozFestival2026 } from './posts/robert-stadlober-rosental-roz-festival-2026';
import { post as adventkonzerteInDerKapuzinerkirche2026 } from './posts/adventkonzerte-in-der-kapuzinerkirche-2026';
import { post as wir4DieJubilaeumstour20262026 } from './posts/wir4-die-jubilaeumstour-2026-2026';
import { post as lansdowneWishYouWellTourPart22026 } from './posts/lansdowne-wish-you-well-tour-part-2-2026';
import { post as melanieBaker2026 } from './posts/melanie-baker-2026';
import { post as symphonieorchesterVorarlbergKonzert3DiakunSchumannDvor2026 } from './posts/symphonieorchester-vorarlberg-konzert-3-diakun-schumann-dvor-2026';
import { post as averageKayo2026 } from './posts/average-kayo-2026';
import { post as oskarHaagLostCauseTour20262026 } from './posts/oskar-haag-lost-cause-tour-2026-2026';
import { post as charityFestival2Tagesticket2026 } from './posts/charity-festival-2-tagesticket-2026';
import { post as post4GaengeGourmetDinner2026 } from './posts/4-gaenge-gourmet-dinner-2026';
import { post as orgelkonzertBachMozartChopinUA2026 } from './posts/orgelkonzert-bach-mozart-chopin-u-a-2026';
import { post as panEnglishComedyTour20262026 } from './posts/pan-english-comedy-tour-2026-2026';
import { post as amadeusConcertsVienna2026 } from './posts/amadeus-concerts-vienna-2026';
import { post as starsOfBoogieWoogieMitDanielEcklbauer2026 } from './posts/stars-of-boogie-woogie-mit-daniel-ecklbauer-2026';
import { post as uebernachtenNeusiedlerSeeFestivalsommer } from './posts/uebernachten-neusiedler-see-festivalsommer';
import { post as oe3GasteinSounds2026PizzeraJausFolkshilfeKarl2026 } from './posts/oe3-gastein-sounds-2026-pizzera-jaus-folkshilfe-karl-2026';
import { post as lilianKlebowGernotHaasOPannenbaum2026 } from './posts/lilian-klebow-gernot-haas-o-pannenbaum-2026';
import { post as eggBigBandWeihnachtskonzert2026 } from './posts/egg-big-band-weihnachtskonzert-2026';
import { post as oe3GasteinSounds2026PaulKalkbrenner2026 } from './posts/oe3-gastein-sounds-2026-paul-kalkbrenner-2026';
import { post as schwarzautalerWiesNOktoberfest20262026 } from './posts/schwarzautaler-wies-n-oktoberfest-2026-2026';
import { post as autumnLeaves2026Festivalpass2026 } from './posts/autumn-leaves-2026-festivalpass-2026';
import { post as letSDanceDieLiveTour20262026 } from './posts/let-s-dance-die-live-tour-2026-2026';
import { post as weihnachtskonzertImKerzenscheinIvaHoelzlNikolovaDaniel2026 } from './posts/weihnachtskonzert-im-kerzenschein-iva-hoelzl-nikolova-daniel-2026';
import { post as benefizkonzertFuerOswaldKiechle2026 } from './posts/benefizkonzert-fuer-oswald-kiechle-2026';
import { post as hellbrunnerSchlosskonzerte2026 } from './posts/hellbrunner-schlosskonzerte-2026';
import { post as gregorMeyleBandUnpluggedDasWohnzimmerkonzert2026 } from './posts/gregor-meyle-band-unplugged-das-wohnzimmerkonzert-2026';
import { post as nuitDesLumieresDinnerkonzertWien2026 } from './posts/nuit-des-lumieres-dinnerkonzert-wien-2026';
import { post as diePaldauerWeihnachtskonzert2026 } from './posts/die-paldauer-weihnachtskonzert-2026';
import { post as derSuessesteWahnsinn2026 } from './posts/der-suesseste-wahnsinn-2026';
import { post as uebernachtenInnsbruckBerge } from './posts/uebernachten-innsbruck-berge';
import { post as sowiFestLessStudyingMoreDancing2026 } from './posts/sowi-fest-less-studying-more-dancing-2026';
import { post as houseOfBanksyWienAnUnauthorizedExhibition2026 } from './posts/house-of-banksy-wien-an-unauthorized-exhibition-2026';
import { post as konzerteInDerMinoritenkircheAdventskonzertInDerMinori2026 } from './posts/konzerte-in-der-minoritenkirche-adventskonzert-in-der-minori-2026';
import { post as poxruckerSistersHorizontSupportRobaRosentalRozFestiva2026 } from './posts/poxrucker-sisters-horizont-support-roba-rosental-roz-festiva-2026';
import { post as bolschoiDonKosakenAdventkonzert2026 } from './posts/bolschoi-don-kosaken-adventkonzert-2026';
import { post as inaRegenRevolutionDerLiebesliederTour2026 } from './posts/ina-regen-revolution-der-liebeslieder-tour-2026';
import { post as eltonJohnTributeDinnerKonzert2026 } from './posts/elton-john-tribute-dinner-konzert-2026';
import { post as mcBomberDieSerioeseTour2026 } from './posts/mc-bomber-die-serioese-tour-2026';
import { post as jazzGrooveFestivalJazzForKids2026 } from './posts/jazz-groove-festival-jazz-for-kids-2026';
import { post as cafeDelMundoGuitarizeTheWorldTour20262026 } from './posts/cafe-del-mundo-guitarize-the-world-tour-2026-2026';
import { post as viktorFranklUndDerTod2026 } from './posts/viktor-frankl-und-der-tod-2026';
import { post as salonSpontanEinImproMusicalFuerAlle62026 } from './posts/salon-spontan-ein-impro-musical-fuer-alle-6-2026';
import { post as atseGrazWienerEislaufverein2026 } from './posts/atse-graz-wiener-eislaufverein-2026';
import { post as gospelProjectWeihnachtskonzertEmmanuel2026 } from './posts/gospel-project-weihnachtskonzert-emmanuel-2026';
import { post as uebernachtenWoertherseeEventsommer } from './posts/uebernachten-woerthersee-eventsommer';
import { post as martinKohlstedtKluftRosentalRozFestival2026 } from './posts/martin-kohlstedt-kluft-rosental-roz-festival-2026';
import { post as barfussImPark2026 } from './posts/barfuss-im-park-2026';
import { post as konzerteInDerMinoritenkircheBarockmusikZurWeihnachtsze2026 } from './posts/konzerte-in-der-minoritenkirche-barockmusik-zur-weihnachtsze-2026';
import { post as konzerteInDerMinoritenkircheVivaldiMeetsPiazzolla2026 } from './posts/konzerte-in-der-minoritenkirche-vivaldi-meets-piazzolla-2026';
import { post as grandFestival20262026 } from './posts/grand-festival-2026-2026';
import { post as chopinVienneseFriendsPianoConcertByCandleGlow2026 } from './posts/chopin-viennese-friends-piano-concert-by-candle-glow-2026';
import { post as charityFestivalDobermannDirtyKurtyBandTheSoulgasStat2026 } from './posts/charity-festival-dobermann-dirty-kurty-band-the-soulgas-stat-2026';
import { post as ukrainischeKlaengeBarockKonzertUkrainischenUndEuropaei2026 } from './posts/ukrainische-klaenge-barock-konzert-ukrainischen-und-europaei-2026';
import { post as rudyGiovanniniWeihnachtskonzert2026 } from './posts/rudy-giovannini-weihnachtskonzert-2026';
import { post as ramazuriCoffeeshockCompanyDieWeltIstNichtGenugTour2026 } from './posts/ramazuri-coffeeshock-company-die-welt-ist-nicht-genug-tour-2026';
import { post as winterFestival20262026 } from './posts/winter-festival-2026-2026';
import { post as palaisOfLightsACandlelitJourney2026 } from './posts/palais-of-lights-a-candlelit-journey-2026';
import { post as nandEsWaereSchoenTour2026 } from './posts/nand-es-waere-schoen-tour-2026';
import { post as andreasFernerBroFessorCheckstDu2026 } from './posts/andreas-ferner-bro-fessor-checkst-du-2026';
import { post as uebernachtenLinzStaedtetrip } from './posts/uebernachten-linz-staedtetrip';
import { post as weihnachtskonzertBoziniKoncertLichterglanzDerStimmenSi2026 } from './posts/weihnachtskonzert-bozini-koncert-lichterglanz-der-stimmen-si-2026';
import { post as erotikUndFetischMesse2026 } from './posts/erotik-und-fetisch-messe-2026';
import { post as weihnachtskonzertKlangquadrat2026 } from './posts/weihnachtskonzert-klangquadrat-2026';
import { post as vivaldi4SeasonsCrossoverKonzert2026 } from './posts/vivaldi-4-seasons-crossover-konzert-2026';
import { post as falcoVillaFuehrungJaenner2027 } from './posts/falco-villa-fuehrung-jaenner-2027';
import { post as impulsoTenorsTotalChristmas2026 } from './posts/impulso-tenors-total-christmas-2026';
import { post as jazzWineMoreMusicFestivalEintagesticketFuerSamstag2026 } from './posts/jazz-wine-more-music-festival-eintagesticket-fuer-samstag-2026';
import { post as theMagicForest2026 } from './posts/the-magic-forest-2026';
import { post as konzertVoicePassionSongsFromOutlanderVikingsTheLast2026 } from './posts/konzert-voice-passion-songs-from-outlander-vikings-the-last-2026';
import { post as konzertOldSchoolBasterdsVintageChristmasMusicShow2026 } from './posts/konzert-old-school-basterds-vintage-christmas-music-show-2026';
import { post as post29GuinnessIrishChristmasFestival2026 } from './posts/29-guinness-irish-christmas-festival-2026';
import { post as jodokcelloWorldTour2026 } from './posts/jodokcello-world-tour-2026';
import { post as benefizkonzertKrebshilfe2026DarknessConfidence2026 } from './posts/benefizkonzert-krebshilfe-2026-darkness-confidence-2026';
import { post as weihnachtlicheLesungFriedrichVonThun2026 } from './posts/weihnachtliche-lesung-friedrich-von-thun-2026';
import { post as konzerteInDerMinoritenkircheTrioCarusoDieDreiTenoere2026 } from './posts/konzerte-in-der-minoritenkirche-trio-caruso-die-drei-tenoere-2026';
import { post as karaokeNight2026 } from './posts/karaoke-night-2026';
import { post as post3TageJazz2027 } from './posts/3-tage-jazz-2027';
import { post as artacts2027 } from './posts/artacts-2027';
import { post as classicEsterhazy2027 } from './posts/classic-esterhazy-2027';
import { post as elevateFestival2027 } from './posts/elevate-festival-2027';
import { post as folkArtFestival2026 } from './posts/folk-art-festival-2026';
import { post as imagoDei2027 } from './posts/imago-dei-2027';
import { post as impulsFestival2027 } from './posts/impuls-festival-2027';
import { post as musiksommerBadSchallerbach2027 } from './posts/musiksommer-bad-schallerbach-2027';
import { post as akkordeonfestivalWien2027 } from './posts/akkordeonfestival-wien-2027';
import { post as interpenetration2026 } from './posts/interpenetration-2026';
import { post as jazzwerkstattGraz2026 } from './posts/jazzwerkstatt-graz-2026';
import { post as klassikImBurghof2026 } from './posts/klassik-im-burghof-2026';
import { post as lisztFestivalRaiding2027 } from './posts/liszt-festival-raiding-2027';
import { post as mozartwoche2027 } from './posts/mozartwoche-2027';
import { post as musicaSacraLinz2026 } from './posts/musica-sacra-linz-2026';
import { post as onTheCouch2026 } from './posts/on-the-couch-2026';
import { post as resonanzen2027 } from './posts/resonanzen-2027';
import { post as tirolerFestspieleErlWinter2026 } from './posts/tiroler-festspiele-erl-winter-2026';
import { post as trickyWomen2027 } from './posts/tricky-women-2027';
import { post as wienModern2026 } from './posts/wien-modern-2026';
import { post as winterfest2026 } from './posts/winterfest-2026';
import { post as genesisLightshowOrgelkonzert2027 } from './posts/genesis-lightshow-orgelkonzert-2027';
import { post as toniMoerwaldPalazzo2026 } from './posts/toni-moerwald-palazzo-2026';
import { post as psalmFestival2027 } from './posts/psalm-festival-2027';
import { post as winterWoodstockDerBlasmusik2027 } from './posts/winter-woodstock-der-blasmusik-2027';
import { post as blackValleyBigBandChristmas2026 } from './posts/black-valley-big-band-christmas-2026';
import { post as hitparade1600Vol22026 } from './posts/hitparade-1600-vol-2-2026';
import { post as konzertZumJahresausklangPhilharmonicEnsemble2026 } from './posts/konzert-zum-jahresausklang-philharmonic-ensemble-2026';
import { post as konzerteInDerMinoritenkircheItalienischeBarockGala2026 } from './posts/konzerte-in-der-minoritenkirche-italienische-barock-gala-2026';
import { post as osterfestspieleSalzburg2027 } from './posts/osterfestspiele-salzburg-2027';
import { post as internationalGuitarFestivalRust2027 } from './posts/international-guitar-festival-rust-2027';
import { post as pumucklDasWeihnachtsfest2026 } from './posts/pumuckl-das-weihnachtsfest-2026';
import { post as bachBeiNachtKlavierkonzertStefanDonner2026 } from './posts/bach-bei-nacht-klavierkonzert-stefan-donner-2026';
import { post as fullMetalMayrhofen2027 } from './posts/full-metal-mayrhofen-2027';
import { post as theaterverandTirolSKasermandlOntour2026 } from './posts/theaterverand-tirol-s-kasermandl-ontour-2026';
import { post as dreiHaselnuesseFuerAschenbroedelNikolausTour2027 } from './posts/drei-haselnuesse-fuer-aschenbroedel-nikolaus-tour-2027';
import { post as kingNoOneTheBurdenOfEmpathyTour20262026 } from './posts/king-no-one-the-burden-of-empathy-tour-2026-2026';
import { post as riesenOrgelKonzert2026 } from './posts/riesen-orgel-konzert-2026';
import { post as festkonzertMit66Jahren2026 } from './posts/festkonzert-mit-66-jahren-2026';
import { post as weihnachtskonzertFingerlosTschejefemFreunde2026 } from './posts/weihnachtskonzert-fingerlos-tschejefem-freunde-2026';
import { post as jazzGrooveFestivalPrinzGrizzleyMitBand2026 } from './posts/jazz-groove-festival-prinz-grizzley-mit-band-2026';
import { post as mariaMaTerzettFtUlliBaeerHommageAnGeorgDanzerDasA2026 } from './posts/maria-ma-terzett-ft-ulli-baeer-hommage-an-georg-danzer-das-a-2026';
import { post as montiBetonsElvisNightGedenkkonzertZum50TodestagDesK2027 } from './posts/monti-betons-elvis-night-gedenkkonzert-zum-50-todestag-des-k-2027';
import { post as vorchdorferNeujahrskonzert20272027 } from './posts/vorchdorfer-neujahrskonzert-2027-2027';
import { post as bolschoiDonKosakenChorAdventskonzert2026 } from './posts/bolschoi-don-kosaken-chor-adventskonzert-2026';
import { post as yogaDrinksWeihnachtsfeiernInnsbruck2026 } from './posts/yoga-drinks-weihnachtsfeiern-innsbruck-2026';
import { post as theaterAusserKontrolle2026 } from './posts/theater-ausser-kontrolle-2026';
import { post as dieZauberfloeteKinderoperInDerKrypta2026 } from './posts/die-zauberfloete-kinderoper-in-der-krypta-2026';
import { post as diagonale2027 } from './posts/diagonale-2027';
import { post as kernoelamazonenKugelKeksKabarettComedyFestival20262026 } from './posts/kernoelamazonen-kugel-keks-kabarett-comedy-festival-2026-2026';
import { post as post52GalakonzertOriginalTirolerKaiserjaegermusik2026 } from './posts/52-galakonzert-original-tiroler-kaiserjaegermusik-2026';
import { post as neujahrskonzert2027ErwinSteinhauerOoeConcertSchrammeln2027 } from './posts/neujahrskonzert-2027-erwin-steinhauer-ooe-concert-schrammeln-2027';
import { post as xzibitKingmakerEuropeanTourPt22026 } from './posts/xzibit-kingmaker-european-tour-pt-2-2026';
import { post as salamMusicArtsFestival2027 } from './posts/salam-music-arts-festival-2027';
import { post as benefizkonzertImAdvent2026 } from './posts/benefizkonzert-im-advent-2026';
import { post as konzertWinterwonderlandBigbandKoeflach2026 } from './posts/konzert-winterwonderland-bigband-koeflach-2026';
import { post as luisAusSuedtirolPfiatiDieAbschiedstour2026 } from './posts/luis-aus-suedtirol-pfiati-die-abschiedstour-2026';
import { post as linzMammaMiaPartyKonzert2026 } from './posts/linz-mamma-mia-party-konzert-2026';
import { post as vorweihnachtlichesKlavierkonzertMitMarioEritreo2026 } from './posts/vorweihnachtliches-klavierkonzert-mit-mario-eritreo-2026';
import { post as zuendstoffLive2026 } from './posts/zuendstoff-live-2026';
import { post as suliPuschbanKiriRakete2026 } from './posts/suli-puschban-kiri-rakete-2026';
import { post as aperolYogaInSalzburg2026 } from './posts/aperol-yoga-in-salzburg-2026';
import { post as zaubererZorresUndDieLiedersammlerinFamilienkonzert2026 } from './posts/zauberer-zorres-und-die-liedersammlerin-familienkonzert-2026';
import { post as symphonieorchesterVorarlbergKonzert4McfallBorodinWalto2027 } from './posts/symphonieorchester-vorarlberg-konzert-4-mcfall-borodin-walto-2027';
import { post as stFlorianerBrucknertageSilvesterkonzert2026 } from './posts/st-florianer-brucknertage-silvesterkonzert-2026';
import { post as adventkonzertInAltenmarkt2026 } from './posts/adventkonzert-in-altenmarkt-2026';
import { post as burgtheaterGuidedTourEnglish2026 } from './posts/burgtheater-guided-tour-english-2026';
import { post as wienerJohannStraussKonzertGala2027 } from './posts/wiener-johann-strauss-konzert-gala-2027';
import { post as lichterweltenSchwarzlsee2026 } from './posts/lichterwelten-schwarzlsee-2026';
import { post as musicalstarsInDerVotivkirche2026 } from './posts/musicalstars-in-der-votivkirche-2026';
import { post as mozartDinnerConcertSalzburg20262026 } from './posts/mozart-dinner-concert-salzburg-2026-2026';
import { post as lipglossLamettaDasNeueMusikkabarettVonGraziaPatricia2026 } from './posts/lipgloss-lametta-das-neue-musikkabarett-von-grazia-patricia-2026';
import { post as baronVonMuenchhausen2026 } from './posts/baron-von-muenchhausen-2026';
import { post as dieSchoeneUndDasBiest2027 } from './posts/die-schoene-und-das-biest-2027';
import { post as tonkuenstlerNeujahrskonzert2027 } from './posts/tonkuenstler-neujahrskonzert-2027';
import { post as kakaozeremonieYogaInInnsbruck2027 } from './posts/kakaozeremonie-yoga-in-innsbruck-2027';
import { post as whiskydenkerSSwingDongDingWeihnachtskonzert2026 } from './posts/whiskydenker-s-swing-dong-ding-weihnachtskonzert-2026';
import { post as masterBootRecordFulci2026 } from './posts/master-boot-record-fulci-2026';
import { post as schubertiade2027 } from './posts/schubertiade-2027';
import { post as benefizveranstaltungSoroptimistClubLeobenNeujahrskonzert2027 } from './posts/benefizveranstaltung-soroptimist-club-leoben-neujahrskonzert-2027';
import { post as neujahrskonzert26EnsEnsembleNeueStreicherGSchichtenA2027 } from './posts/neujahrskonzert-26-ens-ensemble-neue-streicher-g-schichten-a-2027';
import { post as diePeterAlexanderRevueDieShowMitSeinenBestenMelodie2026 } from './posts/die-peter-alexander-revue-die-show-mit-seinen-besten-melodie-2026';
import { post as derKleinePrinz2026 } from './posts/der-kleine-prinz-2026';
import { post as noppenAir2027 } from './posts/noppen-air-2027';
import { post as ellenBabic2026 } from './posts/ellen-babic-2026';
import { post as theChristmasGospel20262026 } from './posts/the-christmas-gospel-2026-2026';
import { post as konzertreiheViiiAdventkonzertMitDerPostwirtmusi2026 } from './posts/konzertreihe-viii-adventkonzert-mit-der-postwirtmusi-2026';
import { post as oDuStilleZeitWeihnachtskonzertStellaVorarlberg2026 } from './posts/o-du-stille-zeit-weihnachtskonzert-stella-vorarlberg-2026';
import { post as bloezingerErich2026 } from './posts/bloezinger-erich-2026';
import { post as walterKammerhoferAmoiOis2027 } from './posts/walter-kammerhofer-amoi-ois-2027';
import { post as dasGrosseSilvesterkonzert2026 } from './posts/das-grosse-silvesterkonzert-2026';
import { post as insiemeDasNeujahrskonzert2027 } from './posts/insieme-das-neujahrskonzert-2027';
import { post as akiStreeterSMadMultiverseFestival2027 } from './posts/aki-streeter-s-mad-multiverse-festival-2027';
import { post as dreikoenigSchlagerDasPartykonzertZumJahresstart2027 } from './posts/dreikoenig-schlager-das-partykonzert-zum-jahresstart-2027';
import { post as oneOrchestraWienAbschlusskonzertDieKunstDesZusammensp2027 } from './posts/one-orchestra-wien-abschlusskonzert-die-kunst-des-zusammensp-2027';
import { post as theaterOhMeinGott2027 } from './posts/theater-oh-mein-gott-2027';
import { post as winterkonzertUniorchesterInnsbruck2027 } from './posts/winterkonzert-uniorchester-innsbruck-2027';
import { post as xMasSpecialPartyWieFrueher2026 } from './posts/x-mas-special-party-wie-frueher-2026';
import { post as klanglichtImPark2026 } from './posts/klanglicht-im-park-2026';
import { post as singleBellsWennDasDerPapaleNochSehNKoennt2026 } from './posts/single-bells-wenn-das-der-papale-noch-seh-n-koennt-2026';
import { post as straussDinnerShow2026 } from './posts/strauss-dinner-show-2026';
import { post as momentsInChurch2027 } from './posts/moments-in-church-2027';
import { post as tangoMeetsLiteratureAchDuLiebesWeihnachtsfest2026 } from './posts/tango-meets-literature-ach-du-liebes-weihnachtsfest-2026';
import { post as winterspieleFlipperRetroVideospiele2027 } from './posts/winterspiele-flipper-retro-videospiele-2027';
import { post as aChristmasCarol2026 } from './posts/a-christmas-carol-2026';
import { post as post6PayerbacherWeihnachtszauberZirkus2026 } from './posts/6-payerbacher-weihnachtszauber-zirkus-2026';
import { post as sonusBrass2026 } from './posts/sonus-brass-2026';
import { post as liebestraumLisztChopinMozartSchumann2027 } from './posts/liebestraum-liszt-chopin-mozart-schumann-2027';
import { post as voicesOfSpirit2027 } from './posts/voices-of-spirit-2027';
import { post as dieMusikAusDemKoenigDerLoewenLiveKonzert2027 } from './posts/die-musik-aus-dem-koenig-der-loewen-live-konzert-2027';
import { post as silvesterkonzertAowValonImeriCarlPhilippFromherz2026 } from './posts/silvesterkonzert-aow-valon-imeri-carl-philipp-fromherz-2026';
import { post as audiFisSkiWeltcupHerrenSchladmingHohenhausTenneRiese2027 } from './posts/audi-fis-ski-weltcup-herren-schladming-hohenhaus-tenne-riese-2027';
import { post as derTalismanKomoedieVonJohannNepomukNestroy2027 } from './posts/der-talisman-komoedie-von-johann-nepomuk-nestroy-2027';
import { post as zoaFestival2027 } from './posts/zoa-festival-2027';
import { post as kabarettSeppiNeubauerHirnMitEi2027 } from './posts/kabarett-seppi-neubauer-hirn-mit-ei-2027';
import { post as floydDivisionTheAustrianPinkFloydShow2027 } from './posts/floyd-division-the-austrian-pink-floyd-show-2027';
import { post as silvesterAmAsitz2026 } from './posts/silvester-am-asitz-2026';
import { post as nachtrodelnAmAsitz2026 } from './posts/nachtrodeln-am-asitz-2026';
import { post as omarSarsamStimmt2027 } from './posts/omar-sarsam-stimmt-2027';
import { post as derUntergangDerTitanic2026 } from './posts/der-untergang-der-titanic-2026';
import { post as lafee20JahreVirusTour2027 } from './posts/lafee-20-jahre-virus-tour-2027';
import { post as dasBesteVonJohnWilliamsLiveKonzert2027 } from './posts/das-beste-von-john-williams-live-konzert-2027';
import { post as eferdingerGauklerfest2027 } from './posts/eferdinger-gauklerfest-2027';
import { post as eferdingerGauklerfestGauklerCowboysUndBanditen2027 } from './posts/eferdinger-gauklerfest-gaukler-cowboys-und-banditen-2027';
import { post as impulsoTenorsTourPassioneTotale2027 } from './posts/impulso-tenors-tour-passione-totale-2027';
import { post as planetFestivalTourPlayoff12027 } from './posts/planet-festival-tour-playoff-1-2027';
import { post as holzaLifelovingTour20272027 } from './posts/holza-lifeloving-tour-2027-2027';
import { post as kabarettGregorSebergSchatzkiste2027 } from './posts/kabarett-gregor-seberg-schatzkiste-2027';
import { post as salzburgerFestspielePfingsten2027 } from './posts/salzburger-festspiele-pfingsten-2027';
import { post as wishboneAshRoadWarriorsTour2027 } from './posts/wishbone-ash-road-warriors-tour-2027';
import { post as wienGimmeGimmePartyKonzert2027 } from './posts/wien-gimme-gimme-party-konzert-2027';
import { post as ausverkauftKabarettGerySeidlNixIsNie2027 } from './posts/ausverkauft-kabarett-gery-seidl-nix-is-nie-2027';
import { post as matthiasEgersdoerferLangsam2027 } from './posts/matthias-egersdoerfer-langsam-2027';
import { post as stPaulerKultursommer2027 } from './posts/st-pauler-kultursommer-2027';
import { post as post34BenefizkonzertDesLionsClubSuedburgenland2026 } from './posts/34-benefizkonzert-des-lions-club-suedburgenland-2026';
import { post as sonnyBoys2027 } from './posts/sonny-boys-2027';
import { post as dieGeggisTheaterAsou2027 } from './posts/die-geggis-theater-asou-2027';
import { post as christianDolezalTantePepi2027 } from './posts/christian-dolezal-tante-pepi-2027';
import { post as lassnitzhoeherNeujahrskonzertMitDemDamensalonorchesterW2027 } from './posts/lassnitzhoeher-neujahrskonzert-mit-dem-damensalonorchester-w-2027';
import { post as neujahrskonzert2027MitDemAustriaFestivalSymphony2027 } from './posts/neujahrskonzert-2027-mit-dem-austria-festival-symphony-2027';
import { post as konzertCrossStrIngsGrooveOnStringsWorldFolkMusicFu2027 } from './posts/konzert-cross-str-ings-groove-on-strings-world-folk-music-fu-2027';
import { post as mitBachAufReisenPeterWaldnerCembalo2027 } from './posts/mit-bach-auf-reisen-peter-waldner-cembalo-2027';
import { post as kraigerSchloesserWinterspaziergang2027 } from './posts/kraiger-schloesser-winterspaziergang-2027';
import { post as erlebnisStiftStGeorgenStiftsfuehrungen2027 } from './posts/erlebnis-stift-st-georgen-stiftsfuehrungen-2027';
import { post as konzertGerrySchweigerMitHerzkraftbandFolkCountry2027 } from './posts/konzert-gerry-schweiger-mit-herzkraftband-folk-country-2027';
import { post as theSpiritOfFreddieMercuryTour20272027 } from './posts/the-spirit-of-freddie-mercury-tour-2027-2027';
import { post as andreasSchlintlAufDemWegZuMir2027 } from './posts/andreas-schlintl-auf-dem-weg-zu-mir-2027';
import { post as maschekDasWar2026DerJahresrueckblick2027 } from './posts/maschek-das-war-2026-der-jahresrueckblick-2027';
import { post as kulturGenussImStiftAdmont2027 } from './posts/kultur-genuss-im-stift-admont-2027';
import { post as sokoStoecklShowUndDinnerMitTamaraTrojaniUndKonstant2027 } from './posts/soko-stoeckl-show-und-dinner-mit-tamara-trojani-und-konstant-2027';
import { post as ottakringerVinylMusicFestival2027Festivalpass2027 } from './posts/ottakringer-vinyl-music-festival-2027-festivalpass-2027';
import { post as myUglyClementineApplyAutonomyTour20272027 } from './posts/my-ugly-clementine-apply-autonomy-tour-2027-2027';
import { post as viennaShorts2027 } from './posts/vienna-shorts-2027';
import { post as dieZitterndenLippenKuahtoaschKonzert2027 } from './posts/die-zitternden-lippen-kuahtoasch-konzert-2027';
import { post as metternichPendl2027 } from './posts/metternich-pendl-2027';
import { post as poetrySlamComebackDesJahres202027 } from './posts/poetry-slam-comeback-des-jahres-2-0-2027';
import { post as abbaMammaMiaAndMuchMore2027 } from './posts/abba-mamma-mia-and-much-more-2027';
import { post as skryptoniteEuropeanTour20272027 } from './posts/skryptonite-european-tour-2027-2027';
import { post as standUpComedyNikolaiBinnerLive2027 } from './posts/stand-up-comedy-nikolai-binner-live-2027';
import { post as streamFestival2027 } from './posts/stream-festival-2027';
import { post as freerideFilmFestivalWieselburg2027 } from './posts/freeride-film-festival-wieselburg-2027';
import { post as ringlstetterBandBellavistaTour20272027 } from './posts/ringlstetter-band-bellavista-tour-2027-2027';
import { post as biedermannUndDieBrandstifter2027 } from './posts/biedermann-und-die-brandstifter-2027';
import { post as vivalisProjectFilmmusikTribute2027 } from './posts/vivalis-project-filmmusik-tribute-2027';
import { post as theRockNRollWrestlingBash2027 } from './posts/the-rock-n-roll-wrestling-bash-2027';
import { post as interAlia2027 } from './posts/inter-alia-2027';
import { post as mozartGranPartitaSerenadeInBDurKv361GranPartita2027 } from './posts/mozart-gran-partita-serenade-in-b-dur-kv-361-gran-partita-2027';
import { post as lazySundayEnglishStandUpComedy2027 } from './posts/lazy-sunday-english-stand-up-comedy-2027';
import { post as kleinesMaedchenGanzGross2027 } from './posts/kleines-maedchen-ganz-gross-2027';
import { post as elementsOfFBalance2027 } from './posts/elements-of-f-balance-2027';
import { post as thorsteinnEinarssonSolsticeTour20272027 } from './posts/thorsteinn-einarsson-solstice-tour-2027-2027';
import { post as theaterSonntagInNewYork2027 } from './posts/theater-sonntag-in-new-york-2027';
// AUTOWRITER-IMPORTS-END

export type { FestivalPost, GalleryImage, FestivalKeyFacts, LineupAct } from './types';

/** All blog posts sorted by publishDate descending (newest first). */import { post as herbstfesteErntedankOesterreich } from './posts/herbstfeste-erntedank-oesterreich';
import { post as christkindlmaerkteOesterreich } from './posts/christkindlmaerkte-oesterreich';
import { post as krampuslaufPerchtenlaufOesterreich } from './posts/krampuslauf-perchtenlauf-oesterreich';
import { post as silvesterOesterreich } from './posts/silvester-oesterreich';
import { post as ballFaschingssaisonOesterreich } from './posts/ball-faschingssaison-oesterreich';

export const ALL_POSTS: FestivalPost[] = [
  ballFaschingssaisonOesterreich,
  silvesterOesterreich,
  krampuslaufPerchtenlaufOesterreich,
  christkindlmaerkteOesterreich,
  herbstfesteErntedankOesterreich,
  langeNachtDerMuseen,
  halloweenOesterreich,
  nationalfeiertagOesterreich,
  besondereUnterkuenfteBurgenland,
  aussergewoehnlichUebernachtenOesterreich,
  novaRock,
  donauinselfest,
  frequency,
  wienChristkindlmarkt,
  wienerSilvesterpfad,
  wienerOpernball,
  wienerNeujahrskonzert,
  wienerFestwochen,
  viennaCityMarathon,
  wienerRegenbogenparade,
  kaiserWiesn,
  wienerGenussfestival,
  viennale,
  salzburgerFestspiele,
  salzburgerChristkindlmarkt,
  salzburgJazzAndTheCity,
  salzburgerDult,
  hahnenkammRennenKitzbuehel,
  innsbruckFestwochenAlteMusik,
  innsbruckChristkindlmarkt,
  tirolerVolksschauspielesTelfs,
  snowbombingMayrhofen,
  europaeischesForumAlpbach,
  linzPflasterspektakel,
  linzerKlangwolke,
  linzerChristkindlmarkt,
  arsElectronicaFestival,
  steyrStadtfest,
  bregenzFestspiele,
  bregenzerFruehling,
  montafonerSommertage,
  feldkirchFestival,
  lustenauMartinimarkt,
  styriarteGraz,
  grazerAufsteirern,
  grazerChristkindlmarkt,
  klagenfurterStadtfest,
  ironmanAustriaKlagenfurt,
  villacherFasching,
  woertherseeBeachvolleyball,
  carinthianSummerOssiach,
  murauStadtfest,
  woertherseeRegatta,
  grafeneggFestival,
  leharFestivalBadIschl,
  esterhazKonzerte,
  pannoniaFields,
  seefestspieleMoerbisch,
  wiesenFest,
  lichterfestMelk,
  retzWeinlesefest,
  linzMarathon,
  electricLove,
  poolbarFestival,
  impulsTanz,
  narzissenfest,
  sommernachtskonzert,
  musikfestivalSteyr,
  glattUndVerkehrt,
  jazzfestWien,
  schlosspieleKobersdorf,
  tirolerFestspiele,
  festDerFreude,
  spitzerMarillenkirtag,
  theUmbilicalBrothersSpeedmouse25thAnniversaryTour2026,
  finkEuropeTour20262026,
  sophiaOderDasEndeDerHumanisten2026,
  angeloKelly2026,
  circusRoncalli2026,
  lumpazivagabundusNestroyIm34Takt2026,
  soundingIslandsOliverMallyPeterSchneider2026,
  altstadtRundgangDeutsch2026,
  imperialGalaConcert2026,
  disneySArielleDieMeerjungfrau2026,
  sonosCliq2026,
  uebernachtenGrazKonzertbesucher,
  dieMusikVonHarryPotterDasKonzert2026,
  peterCorneliusBandZeitlos2026,
  mariaTheresiaDasMusical2026,
  subwayToSally2026,
  klassischeKonzerteHausDerMusik2026,
  vivaldiVierJahreszeitenKonzert2026,
  wienerMozartKonzertMusikverein2026,
  eltonJohnBillyJoelTribute2026,
  blackSeaDahu2026,
  mcYankooLive2026,
  uebernachtenWienGuenstig,
  theDarkTenor2026,
  freddieMercuryOperaShow2026,
  scienceBustersForKids2026,
  mariaUndDieFledermaus2026,
  konzerteInDerMinoritenkircheGrandeMusica2026,
  viennaDeathfest20262026,
  rockPubRevivalFestivalVol12026,
  zipfZapfFest2026,
  marinAlsopHorizonteBenefizkonzert2026,
  pavelShalmanBokiRadenkovicElectricRoseKlezmoreFestiva2026,
  tomWalekDerOe3MicromannLive2026,
  konzerteInDerPeterskircheWien2026,
  designDistrictLivingLifestyleMesse2026,
  againstTheCurrent2026,
  neilDiamondMoments2026,
  derDienerZweierHerren2026,
  steamingSatellites2026,
  uebernachtenSalzburgFestspielzeit,
  kreiskyAdieuUnsterblichkeitRosentalRozFestival2026,
  robertStadloberRosentalRozFestival2026,
  adventkonzerteInDerKapuzinerkirche2026,
  wir4DieJubilaeumstour20262026,
  lansdowneWishYouWellTourPart22026,
  melanieBaker2026,
  symphonieorchesterVorarlbergKonzert3DiakunSchumannDvor2026,
  averageKayo2026,
  oskarHaagLostCauseTour20262026,
  charityFestival2Tagesticket2026,
  post4GaengeGourmetDinner2026,
  orgelkonzertBachMozartChopinUA2026,
  panEnglishComedyTour20262026,
  amadeusConcertsVienna2026,
  starsOfBoogieWoogieMitDanielEcklbauer2026,
  uebernachtenNeusiedlerSeeFestivalsommer,
  oe3GasteinSounds2026PizzeraJausFolkshilfeKarl2026,
  lilianKlebowGernotHaasOPannenbaum2026,
  eggBigBandWeihnachtskonzert2026,
  oe3GasteinSounds2026PaulKalkbrenner2026,
  schwarzautalerWiesNOktoberfest20262026,
  autumnLeaves2026Festivalpass2026,
  letSDanceDieLiveTour20262026,
  weihnachtskonzertImKerzenscheinIvaHoelzlNikolovaDaniel2026,
  benefizkonzertFuerOswaldKiechle2026,
  hellbrunnerSchlosskonzerte2026,
  gregorMeyleBandUnpluggedDasWohnzimmerkonzert2026,
  nuitDesLumieresDinnerkonzertWien2026,
  diePaldauerWeihnachtskonzert2026,
  derSuessesteWahnsinn2026,
  uebernachtenInnsbruckBerge,
  sowiFestLessStudyingMoreDancing2026,
  houseOfBanksyWienAnUnauthorizedExhibition2026,
  konzerteInDerMinoritenkircheAdventskonzertInDerMinori2026,
  poxruckerSistersHorizontSupportRobaRosentalRozFestiva2026,
  bolschoiDonKosakenAdventkonzert2026,
  inaRegenRevolutionDerLiebesliederTour2026,
  eltonJohnTributeDinnerKonzert2026,
  mcBomberDieSerioeseTour2026,
  jazzGrooveFestivalJazzForKids2026,
  cafeDelMundoGuitarizeTheWorldTour20262026,
  viktorFranklUndDerTod2026,
  salonSpontanEinImproMusicalFuerAlle62026,
  atseGrazWienerEislaufverein2026,
  gospelProjectWeihnachtskonzertEmmanuel2026,
  uebernachtenWoertherseeEventsommer,
  martinKohlstedtKluftRosentalRozFestival2026,
  barfussImPark2026,
  konzerteInDerMinoritenkircheBarockmusikZurWeihnachtsze2026,
  konzerteInDerMinoritenkircheVivaldiMeetsPiazzolla2026,
  grandFestival20262026,
  chopinVienneseFriendsPianoConcertByCandleGlow2026,
  charityFestivalDobermannDirtyKurtyBandTheSoulgasStat2026,
  ukrainischeKlaengeBarockKonzertUkrainischenUndEuropaei2026,
  rudyGiovanniniWeihnachtskonzert2026,
  ramazuriCoffeeshockCompanyDieWeltIstNichtGenugTour2026,
  winterFestival20262026,
  palaisOfLightsACandlelitJourney2026,
  nandEsWaereSchoenTour2026,
  andreasFernerBroFessorCheckstDu2026,
  uebernachtenLinzStaedtetrip,
  weihnachtskonzertBoziniKoncertLichterglanzDerStimmenSi2026,
  erotikUndFetischMesse2026,
  weihnachtskonzertKlangquadrat2026,
  vivaldi4SeasonsCrossoverKonzert2026,
  falcoVillaFuehrungJaenner2027,
  impulsoTenorsTotalChristmas2026,
  jazzWineMoreMusicFestivalEintagesticketFuerSamstag2026,
  theMagicForest2026,
  konzertVoicePassionSongsFromOutlanderVikingsTheLast2026,
  konzertOldSchoolBasterdsVintageChristmasMusicShow2026,
  post29GuinnessIrishChristmasFestival2026,
  jodokcelloWorldTour2026,
  benefizkonzertKrebshilfe2026DarknessConfidence2026,
  weihnachtlicheLesungFriedrichVonThun2026,
  konzerteInDerMinoritenkircheTrioCarusoDieDreiTenoere2026,
  karaokeNight2026,
  post3TageJazz2027,
  artacts2027,
  classicEsterhazy2027,
  elevateFestival2027,
  folkArtFestival2026,
  imagoDei2027,
  impulsFestival2027,
  musiksommerBadSchallerbach2027,
  akkordeonfestivalWien2027,
  interpenetration2026,
  jazzwerkstattGraz2026,
  klassikImBurghof2026,
  lisztFestivalRaiding2027,
  mozartwoche2027,
  musicaSacraLinz2026,
  onTheCouch2026,
  resonanzen2027,
  tirolerFestspieleErlWinter2026,
  trickyWomen2027,
  wienModern2026,
  winterfest2026,
  genesisLightshowOrgelkonzert2027,
  toniMoerwaldPalazzo2026,
  psalmFestival2027,
  winterWoodstockDerBlasmusik2027,
  blackValleyBigBandChristmas2026,
  hitparade1600Vol22026,
  konzertZumJahresausklangPhilharmonicEnsemble2026,
  konzerteInDerMinoritenkircheItalienischeBarockGala2026,
  osterfestspieleSalzburg2027,
  internationalGuitarFestivalRust2027,
  pumucklDasWeihnachtsfest2026,
  bachBeiNachtKlavierkonzertStefanDonner2026,
  fullMetalMayrhofen2027,
  theaterverandTirolSKasermandlOntour2026,
  dreiHaselnuesseFuerAschenbroedelNikolausTour2027,
  kingNoOneTheBurdenOfEmpathyTour20262026,
  riesenOrgelKonzert2026,
  festkonzertMit66Jahren2026,
  weihnachtskonzertFingerlosTschejefemFreunde2026,
  jazzGrooveFestivalPrinzGrizzleyMitBand2026,
  mariaMaTerzettFtUlliBaeerHommageAnGeorgDanzerDasA2026,
  montiBetonsElvisNightGedenkkonzertZum50TodestagDesK2027,
  vorchdorferNeujahrskonzert20272027,
  bolschoiDonKosakenChorAdventskonzert2026,
  yogaDrinksWeihnachtsfeiernInnsbruck2026,
  theaterAusserKontrolle2026,
  dieZauberfloeteKinderoperInDerKrypta2026,
  diagonale2027,
  kernoelamazonenKugelKeksKabarettComedyFestival20262026,
  post52GalakonzertOriginalTirolerKaiserjaegermusik2026,
  neujahrskonzert2027ErwinSteinhauerOoeConcertSchrammeln2027,
  xzibitKingmakerEuropeanTourPt22026,
  salamMusicArtsFestival2027,
  benefizkonzertImAdvent2026,
  konzertWinterwonderlandBigbandKoeflach2026,
  luisAusSuedtirolPfiatiDieAbschiedstour2026,
  linzMammaMiaPartyKonzert2026,
  vorweihnachtlichesKlavierkonzertMitMarioEritreo2026,
  zuendstoffLive2026,
  suliPuschbanKiriRakete2026,
  aperolYogaInSalzburg2026,
  zaubererZorresUndDieLiedersammlerinFamilienkonzert2026,
  symphonieorchesterVorarlbergKonzert4McfallBorodinWalto2027,
  stFlorianerBrucknertageSilvesterkonzert2026,
  adventkonzertInAltenmarkt2026,
  burgtheaterGuidedTourEnglish2026,
  wienerJohannStraussKonzertGala2027,
  lichterweltenSchwarzlsee2026,
  musicalstarsInDerVotivkirche2026,
  mozartDinnerConcertSalzburg20262026,
  lipglossLamettaDasNeueMusikkabarettVonGraziaPatricia2026,
  baronVonMuenchhausen2026,
  dieSchoeneUndDasBiest2027,
  tonkuenstlerNeujahrskonzert2027,
  kakaozeremonieYogaInInnsbruck2027,
  whiskydenkerSSwingDongDingWeihnachtskonzert2026,
  masterBootRecordFulci2026,
  schubertiade2027,
  benefizveranstaltungSoroptimistClubLeobenNeujahrskonzert2027,
  neujahrskonzert26EnsEnsembleNeueStreicherGSchichtenA2027,
  diePeterAlexanderRevueDieShowMitSeinenBestenMelodie2026,
  derKleinePrinz2026,
  noppenAir2027,
  ellenBabic2026,
  theChristmasGospel20262026,
  konzertreiheViiiAdventkonzertMitDerPostwirtmusi2026,
  oDuStilleZeitWeihnachtskonzertStellaVorarlberg2026,
  bloezingerErich2026,
  walterKammerhoferAmoiOis2027,
  dasGrosseSilvesterkonzert2026,
  insiemeDasNeujahrskonzert2027,
  akiStreeterSMadMultiverseFestival2027,
  dreikoenigSchlagerDasPartykonzertZumJahresstart2027,
  oneOrchestraWienAbschlusskonzertDieKunstDesZusammensp2027,
  theaterOhMeinGott2027,
  winterkonzertUniorchesterInnsbruck2027,
  xMasSpecialPartyWieFrueher2026,
  klanglichtImPark2026,
  singleBellsWennDasDerPapaleNochSehNKoennt2026,
  straussDinnerShow2026,
  momentsInChurch2027,
  tangoMeetsLiteratureAchDuLiebesWeihnachtsfest2026,
  winterspieleFlipperRetroVideospiele2027,
  aChristmasCarol2026,
  post6PayerbacherWeihnachtszauberZirkus2026,
  sonusBrass2026,
  liebestraumLisztChopinMozartSchumann2027,
  voicesOfSpirit2027,
  dieMusikAusDemKoenigDerLoewenLiveKonzert2027,
  silvesterkonzertAowValonImeriCarlPhilippFromherz2026,
  audiFisSkiWeltcupHerrenSchladmingHohenhausTenneRiese2027,
  derTalismanKomoedieVonJohannNepomukNestroy2027,
  zoaFestival2027,
  kabarettSeppiNeubauerHirnMitEi2027,
  floydDivisionTheAustrianPinkFloydShow2027,
  silvesterAmAsitz2026,
  nachtrodelnAmAsitz2026,
  omarSarsamStimmt2027,
  derUntergangDerTitanic2026,
  lafee20JahreVirusTour2027,
  dasBesteVonJohnWilliamsLiveKonzert2027,
  eferdingerGauklerfest2027,
  eferdingerGauklerfestGauklerCowboysUndBanditen2027,
  impulsoTenorsTourPassioneTotale2027,
  planetFestivalTourPlayoff12027,
  holzaLifelovingTour20272027,
  kabarettGregorSebergSchatzkiste2027,
  salzburgerFestspielePfingsten2027,
  wishboneAshRoadWarriorsTour2027,
  wienGimmeGimmePartyKonzert2027,
  ausverkauftKabarettGerySeidlNixIsNie2027,
  matthiasEgersdoerferLangsam2027,
  stPaulerKultursommer2027,
  post34BenefizkonzertDesLionsClubSuedburgenland2026,
  sonnyBoys2027,
  dieGeggisTheaterAsou2027,
  christianDolezalTantePepi2027,
  lassnitzhoeherNeujahrskonzertMitDemDamensalonorchesterW2027,
  neujahrskonzert2027MitDemAustriaFestivalSymphony2027,
  konzertCrossStrIngsGrooveOnStringsWorldFolkMusicFu2027,
  mitBachAufReisenPeterWaldnerCembalo2027,
  kraigerSchloesserWinterspaziergang2027,
  erlebnisStiftStGeorgenStiftsfuehrungen2027,
  konzertGerrySchweigerMitHerzkraftbandFolkCountry2027,
  theSpiritOfFreddieMercuryTour20272027,
  andreasSchlintlAufDemWegZuMir2027,
  maschekDasWar2026DerJahresrueckblick2027,
  kulturGenussImStiftAdmont2027,
  sokoStoecklShowUndDinnerMitTamaraTrojaniUndKonstant2027,
  ottakringerVinylMusicFestival2027Festivalpass2027,
  myUglyClementineApplyAutonomyTour20272027,
  viennaShorts2027,
  dieZitterndenLippenKuahtoaschKonzert2027,
  metternichPendl2027,
  poetrySlamComebackDesJahres202027,
  abbaMammaMiaAndMuchMore2027,
  skryptoniteEuropeanTour20272027,
  standUpComedyNikolaiBinnerLive2027,
  streamFestival2027,
  freerideFilmFestivalWieselburg2027,
  ringlstetterBandBellavistaTour20272027,
  biedermannUndDieBrandstifter2027,
  vivalisProjectFilmmusikTribute2027,
  theRockNRollWrestlingBash2027,
  interAlia2027,
  mozartGranPartitaSerenadeInBDurKv361GranPartita2027,
  lazySundayEnglishStandUpComedy2027,
  kleinesMaedchenGanzGross2027,
  elementsOfFBalance2027,
  thorsteinnEinarssonSolsticeTour20272027,
  theaterSonntagInNewYork2027,
  // AUTOWRITER-POSTS-END
].sort(
  (a, b) => new Date(b.publishDate).getTime() - new Date(a.publishDate).getTime()
);

export function getPostBySlug(slug: string): FestivalPost | undefined {
  return ALL_POSTS.find(p => p.slug === slug);
}

export function getPostsByCategory(category: string): FestivalPost[] {
  return ALL_POSTS.filter(p => p.category === category);
}

/** @deprecated Use ALL_POSTS instead */
export const FESTIVAL_POSTS = ALL_POSTS;

/** @deprecated Use getPostBySlug instead */
export function getFestivalBySlug(slug: string): FestivalPost | undefined {
  return getPostBySlug(slug);
}

/** @deprecated Use ALL_POSTS.map(p => p.slug) instead */
export function getAllFestivalSlugs(): string[] {
  return ALL_POSTS.map(p => p.slug);
}
