# Sumpel Scanner — versie 0.1.32

Een zelfstandige Nederlandstalige mobiele web-app voor het scannen van documenten.
De interface sluit aan bij de Sumpel-stijl: blauw-witte vormgeving, grote knoppen,
duidelijke schermen en eenvoudige bediening. Het app-pictogram en logo in de appbalk gebruiken het aangeleverde Sumpel Scanner-icoon.

## Installatie op jouw hosting

1. Pak de ZIP uit op je computer. De map `sumpel-scan` bevat de volledige app.
2. Upload de **inhoud** van die map met FTP/SFTP naar bijvoorbeeld
   `public_html/sumpel-scan/`. Behoud de mapstructuur.
3. Open op je smartphone bijvoorbeeld `https://deeflab.com/sumpel-scan/`.
   Dit is een voorbeeld-URL; gebruik de werkelijke locatie waar je de bestanden
   hebt geüpload. Zorg dat HTTPS actief is.
4. Gebruik bij voorkeur Chrome op Android of Safari op iOS. Sta cameratoegang toe
   wanneer de browser erom vraagt.
5. Tik op **App installeren** op het startscherm. Als Chrome een installatievenster
   aanbiedt, bevestig je dit. Zo niet, volg de instructies voor het browsermenu.
   Open de app daarna via het app-icoon. Het manifest vraagt om standalone (geen browserbalk, niet fullscreen).
   Android en de browser bepalen de zichtbaarheid van de systeemnavigatie. Sluit en heropen een oudere installatie
   om de gewijzigde manifestgegevens te ontvangen. Als de oude weergave of het
   oude pictogram behouden blijft, kan opnieuw installeren nodig zijn. Exporteer
   belangrijke scans vooraf; wis geen browsergegevens.

Er is geen PHP, database op de server, API-sleutel, CDN, Node.js-runtime of
build-stap nodig. Alle benodigde JavaScript en CSS worden meegeleverd.
Het is belangrijk dat de server `.js` en `.webmanifest` als geldige webbestanden
serveert. Open de pagina **niet** via een lokaal `file://`-adres.

Voor een lokale test op de computer kun je met Python uitvoeren:
`python -m http.server 8000`
vanuit de map sumpel-scan en dan naar http://localhost:8000 gaan.
Op een smartphone is een IP-adres met gewone HTTP meestal niet voldoende voor
cameratoegang: gebruik HTTPS via hosting.

## Testen op je smartphone

1. Open op het hoofdscherm een bestaand document of tik **Nieuw document**.
   In het paginaoverzicht kun je de naam wijzigen, foto’s kiezen en pagina’s
   toevoegen. Tik **Scannen**. De camera opent direct.
   Houd een blad op een contrasterende achtergrond met
   alle vier de hoeken in beeld. De camera toont geen uitsnijkader; de
   interne randdetectie blijft actief voor automatische opname.
2. Tik op de witte sluiter. Probeer ook **Automatisch**: een stabiel en voldoende
   scherp herkend document wordt vanzelf opgenomen.
3. Controleer het automatisch voorgestelde uitsnijkader. Versleep de vier
   ronde hoeken of sleep een zijde via de lijn of het langwerpige handvat.
   Een zijde verschuift parallel aan zichzelf. Het uitsnijkader vergroot
   het gevonden document, maar
   de oorspronkelijke foto blijft intact. Het zoompercentage verschijnt tijdens
   het knijpen bovenaan beide voorbeeldschermen (100% is de startweergave).
   Het uitsnijdscherm vult het hele
   appvenster. Knijp met twee vingers om in en uit te zoomen en sleep buiten
   het kader en de handvatten om de foto te verschuiven. De grotere loep vergroot 8× tijdens
   het slepen. Uitzoomen toont de hele bronfoto zonder de uitsnijhoeken te
   wijzigen. **Alles** selecteert de gehele foto. **Annuleren** gaat direct
   terug naar de camera (of naar het vorige scherm bij een geïmporteerde foto
   of bij het opnieuw uitsnijden).
4. Tik **Volgende**. De perspectiefcorrectie maakt van de vierhoek een rechte
   pagina die meteen schermvullend wordt getoond. Pas hier is de keuze uit
   A0–A6 of **Origineel** beschikbaar. Standaard blijft de gemeten verhouding
   behouden; bij A0–A6 wordt de scan in verhouding op het gekozen blad
   geplaatst, met witte opvulling waar nodig. Een ander standaardformaat
   kan in de instellingen voor na het bevestigen van de crop gekozen worden. Ook hier kun je knijpen
   en verschuiven. Probeer Auto, Origineel, Grijs en Zwart-wit; draai de scan indien nodig.
5. Tik **Opslaan**. De scan wordt aan het huidige document toegevoegd en je
   keert terug naar het overzicht. Tik opnieuw op Scannen voor een volgende
   pagina. Via de foto of het potlood open je een pagina. Swipe bij 100% zoom
   links of rechts door de opgeslagen pagina's; zoom je in, dan verschuift
   een sleepbeweging alleen de foto. De paginateller toont de positie.
   Sla onbewaarde bewerkingen eerst op of annuleer ze. Gebruik de pijlen
   in het overzicht voor de volgorde, of houd de zes puntjes op een tegel vast
   en versleep deze naar de gewenste positie. De lijst scrolt zo nodig mee en
   de nieuwe volgorde wordt bij het loslaten opgeslagen. Paginatitels zijn vaste labels.
6. Tik op het groene PDF-pictogram voor een afzonderlijke pagina, of op
   **Alle** bij meerdere pagina’s voor het volledige document. Kies kwaliteit
   en het voorgeselecteerde formaat. Bij één formaat, zoals A4, selecteert de
   app dit automatisch; bij gemengde formaten behoudt Origineel de vorm
   van iedere pagina. Hoog verwerkt de bronfoto rechtstreeks
   voor maximaal circa 300 dpi op A4; Normaal maximaal circa 150 dpi en Compact
   circa 100 dpi. De werkelijke resolutie (pixels en dpi) staat na exporteren op
   het scherm. Bij een kleine bron worden geen pixels kunstmatig toegevoegd.
   De PDF krijgt exacte ISO-pagina-afmetingen
   en de gecorrigeerde scan wordt zonder rekken of afsnijden gecentreerd,
   met witte ruimte waar de verhoudingen verschillen.
7. Indien jouw browser bestanden kan delen, kun je ook **Delen** gebruiken:
   bij een nog niet gegenereerde PDF maakt de eerste tik het bestand aan; een
   tweede tik opent het deelmenu. Dit is nodig om browserbeveiliging rond
   gebruikersinteractie te respecteren.
8. Herlaad de pagina en controleer of je gescande pagina's nog aanwezig zijn.
   Probeer na de eerste succesvolle installatie ook een offline herlading.

Met **Foto kiezen** kun je een bestaande afbeelding verwerken zonder live camera.
`examples/testdocument.jpg` is een synthetische schuine documentfoto waarmee je
de randdetectie en perspectiefcorrectie kunt proberen. Bewaar die foto eerst op
je smartphone. De app kan ook via het camerafoutscherm de gewone camera-interface
van het toestel gebruiken als live cameratoegang niet lukt.

## Bestandsstructuur

| Bestand | Verantwoordelijkheid |
| --- | --- |
| index.html | Semantische schermen, invoer en SVG-interfacepictogrammen |
| css/styles.css | Gedeelde kleurvariabelen, knoppen, kaarten en responsive layout |
| js/app.js | Applicatiestand, navigatie, pagina's, instellingen en feedback |
| js/camera.js | Camerastream, live randdetectie, overlay, automatische opname |
| js/crop-editor.js | Touchbediening van hoeken, vergrootglas en visualisatie |
| js/vision.js | Herbruikbare beeldalgoritmes, zuivere JavaScript-functies |
| js/vision-worker.js | Achtergrondthread voor zware beeldverwerking |
| js/images.js | Canvas, beelddecodering, JPEG, rotatie en worker-client |
| js/storage.js | Lokale documentenopslag met IndexedDB en migratie van oude concepten |
| js/pdf.js | Multipagina-PDF-export, JPEG-compressie en bestandsnaam |
| manifest.webmanifest | PWA-metadata |
| sw.js | Service worker voor offline gebruik |
| icons/ | Voorlopige scanner-appiconen |
| tests/ | Geautomatiseerde tests voor de kernalgoritmes |
| examples/ | Schuine synthetische testfoto |

De randdetectie werkt met grijswaarden, meerdere drempels, verbonden componenten,
convexe omhulsels, randsterkte en de richting van helderheidsverschillen rond
de vier paginaranden. Een donkere smartphoneschaduw wordt zo minder snel als
papier gezien. Automatische opname vereist een hogere betrouwbaarheid en
stabiele hoeken. Gebruik handmatige opname bij onvoldoende contrast, zeer
donker papier of wanneer buitenranden onder een schaduw verdwijnen. De correctie gebruikt een projectieve transformatie
met bilineaire interpolatie. Beeldverbetering schat de plaatselijke helderheid.
De PDF-writer maakt een PDF 1.4 met JPEG-afbeeldingen, paginaboom en cross-reference-tabel.

Er is bewust geen externe OpenCV.js- of jsPDF-dependency toegevoegd: deze eerste
versie is compact, zelfvoorzienend en volledig offline na een succesvolle cache.
Vanaf 0.1.6 bevat index.html alle JavaScript en CSS die de app nodig heeft,
inclusief de achtergrondthread voor beeldverwerking. De losse bronbestanden
onder js/ blijven beschikbaar voor verdere ontwikkeling. Na bronwijzigingen
genereert node build.mjs de nieuwe index.html; voor gebruik op GitHub is geen
buildstap nodig. Upload index.html en sw.js naar de hoofdmap van de repository,
en bewaar de bronbestanden in hun mappen. Een oude js/v015-map mag blijven staan.
De versie op het hoofdscherm verschijnt pas na een geslaagde initialisatie.
Sluit de PWA volledig en open ze opnieuw als een oude versie verschijnt.
Wis geen sitegegevens: daar kunnen lokaal bewaarde scans in staan.

## Privacy, beperkingen en teststatus

- Camerabeelden, originele foto's, uitgesneden pagina's en PDF's worden uitsluitend
  op het toestel verwerkt. Geen upload of externe OCR.
- Documenten worden onafhankelijk lokaal bewaard in de browser, zolang IndexedDB
  en browseropslag beschikbaar blijven. Het hoofdscherm leest alleen kleine
  documentgegevens en miniaturen; de originele beelden worden bij het openen
  ingelezen. Dit is **geen** permanente back-up; wis je sitegegevens of gaat
  browseropslag verloren, dan kunnen de scans verdwijnen. Exporteer belangrijke
  documenten als PDF voordat je de app verwijdert of browsergegevens wist.
- Maximumafmetingen: 4400 pixels lange zijde voor de ingelezen bron,
  1800 pixels voor de gecorrigeerde schermpreview en 3508 pixels lange zijde
  voor een hoogwaardige PDF rechtstreeks uit de bron. Nieuwe pagina’s bewaren
  de originele foto, uitsnede, rotatie en filterinstellingen met een kleine miniatuur
  en (als al beschikbaar) een gecodeerde schermpreview voor snel bladeren. Camerakwaliteit hangt bovendien af van
  de browser en het toestel. PDF-export heeft drie resolutie-/compressieprofielen.
- Randdetectie en automatische opname zijn heuristisch. Witte bladen op een witte
  tafel, schaduwen, gevouwen documenten en weinig contrast kunnen onjuiste of
  geen randen opleveren. Handmatige correctie blijft altijd mogelijk.
- HEIC en andere fotoformaten zijn afhankelijk van de decoder in de browser.
- De gegenereerde PDF is een beeld-PDF, nog zonder doorzoekbare OCR-tekst.
- Automatische opname, zaklamp en bestanden delen zijn afhankelijk van
  browser-/apparaatondersteuning.
- Getest: 75 Node.js-tests voor hoekdetectie, perspectief, filters, PDF-structuur
  en bestandsnaam, inclusief schaduwscenario’s, lichte ondergronden, uitsnijkadergeometrie en PWA-configuratie. Een PDF met twee echte JPEG-pagina's is onafhankelijk geopend
  en gerenderd met PyMuPDF. De synthetische perspectieffoto werd correct herkend.
- De automatische UI-test kon niet worden uitgevoerd: de beschikbare
  Chromium-installatie had geen uitvoerbare browserbinary. De echte mobiele
  interface, camera, touchscreen, PWA-installatie en IndexedDB-herstel zijn dus
  nog niet op een smartphone geverifieerd.

## Wijzigingen 0.1.26 — echte documentmap

- De File System Access API bewaart volledige, bewerkbare scans in de door de gebruiker toegekende map. De app stelt Documenten voor en maakt daar automatisch de submap Sumpel Scanner aan. De bestanden hebben het verliesvrije .sscan-formaat; PDF-export blijft ongewijzigd.
- Eénmalige mapkeuze en lees-/schrijftoestemming via het systeem zijn nodig. De mapkoppeling wordt in IndexedDB onthouden; bij normale updates blijft deze behouden. Na wissen van sitegegevens moet dezelfde map opnieuw worden gekoppeld, maar de bestanden buiten de browser blijven bestaan.
- Oude lokale scans worden eenmalig gekopieerd zonder nieuwere bestanden te overschrijven. Zodra de map gekoppeld is, bepaalt de fysieke map het overzicht. Verwijdermarkeringen verhinderen herstel van oude verwijderde scans.
- Bij tijdelijke schrijffouten wordt een wijziging waar mogelijk in de browser klaargezet en na herverbinden veilig verwerkt. Zonder maptoegang kunnen geen nieuwe scans worden gemaakt wanneer de browser maptoegang ondersteunt.
- Browsers zonder File System Access API blijven de vorige browseropslag gebruiken met een duidelijke waarschuwing. Gebruik een recente Chrome-versie op Android. De systeemmapkiezer kan niet automatisch worden overgeslagen.

## Wijzigingen 0.1.25

- Gebruikt het bijgewerkte aangeleverde PDF-pictogram als inline SVG.
- Geen onderdeel Documenten en reservekopie in Instellingen, geen handmatige
  herstelknoppen. Documenten worden bij het opstarten uit dezelfde lokale
  database en automatische reserveopslag ingeladen. Tijdelijke fouten worden
  automatisch opnieuw geprobeerd in het overzicht.
- Verwijderen wist het document, de pagina's, previews en miniaturen uit
  de database en beide lokale reserveopslagen. Alleen een kleine marker met
  document-ID en tijdstip blijft behouden om onbedoeld herstel te verhinderen.
  Als een opslag tijdelijk niet bereikbaar is wordt de opruiming herhaald.
- Bestaande database/store, origin, manifest-identiteit en reserveformaten
  blijven ongewijzigd. Installeer niet opnieuw, wis geen sitegegevens en
  behoud dezelfde URL en dezelfde browser/profiel. Een export die eerder
  door de gebruiker buiten de app is opgeslagen, wordt niet verwijderd.
  De app kan bestanden die al buiten alle lokale opslag zijn verdwenen niet
  terughalen; browsers laten geen gegarandeerde fysieke overschrijving toe.

## Wijzigingen 0.1.24 — automatisch documentenbehoud

- Bestaande documenten worden bij het openen automatisch uit de ongewijzigde database en lokale herstelkopieën geladen. Bij een tijdelijke fout of onvolledige lijst wordt opnieuw gecontroleerd, ook bij terugkeer naar de app.
- De service worker controleert bij terugkeer naar de app opnieuw op updates en herlaadt alleen op een veilig moment in het documentenoverzicht, nooit tijdens een bewerking of een nog lopende opslag.
- Herstel gebeurt zonder extra knoppen of succesmeldingen in het overzicht. Alleen bij een werkelijk opslagprobleem volgt een waarschuwing; handmatige reservekopieën blijven in Instellingen.
- Als OPFS-schrijven niet beschikbaar is, bewaart de app herstelkopieën lokaal in een afzonderlijke, versie-onafhankelijke Cache Storage-cache. Originele beelden en verwijdermarkeringen blijven behouden.
- Een kleine lokale lijst van uitsluitend bewaarde document-ID's helpt detecteren dat gegevens ontbreken. Het is geen vervanging van de originele bestanden.
- Wis bij een update geen websitegegevens en blijf dezelfde URL en browser gebruiken. Een PWA kan geen gegevens terughalen die buiten zijn opslaglocatie liggen of fysiek zijn gewist.

## Wijzigingen 0.1.23

- Het aangeleverde pdf.svg vormt het PDF-icoon in de app. De kleur past zich aan de bijbehorende knop aan.
- In het paginaoverzicht heet de gezamenlijke PDF-exportknop ‘Alle’.
- Documentenopslag en automatische reservekopieën blijven ongewijzigd.

## Wijzigingen 0.1.22 — gegevensbehoud

- Naast de bestaande IndexedDB-database maakt de app automatisch een
  versie-onafhankelijke herstelkopie per document in de origin-private
  bestandopslag (OPFS), als de browser deze mogelijkheid biedt. Bij het openen
  worden beide opslaglocaties gecontroleerd en ontbrekende/nieuwere documenten
  teruggezet. Bewuste verwijderingen krijgen een verwijdermarkering zodat ze
  niet opnieuw verschijnen.
- In Instellingen > Documenten en reservekopie kun je een volledig
  `.sumpelscan`-reservebestand downloaden en terugzetten. Alle beelden blijven
  bytegetrouw, inclusief originele foto’s en bewerkingsgegevens; bestaande
  documenten worden bij import nooit overschreven.
- Lokale opslag controleren toont de status en het gebruikte websiteadres.
  Onleesbare pagina’s worden niet stilzwijgend uit een document verwijderd.
- De eerste start kan langer duren doordat bestaande scans worden
  veiliggesteld. Een reservekopie in OPFS beschermt tegen verlies van de
  afzonderlijke database, maar niet tegen het wissen van alle sitegegevens,
  het wisselen van domein/browserprofiel of verlies van het toestel.
  Bewaar daarom een reservebestand bij je eigen bestanden. Reeds fysiek
  gewiste scans kunnen niet door een software-update worden teruggehaald.

## Wijzigingen 0.1.21

- Het originele transparante icoon wordt rechtstreeks op de blauwe header getoond; de installatie-iconen blijven ongewijzigd.
- De sleepgrip staat links vóór de paginavoorvertoning, met een eigen verticale aanraakzone.
- Het PDF-icoon toont de drie letters duidelijk; geselecteerde tegels krijgen een gecentreerd vectorvinkje.
- Bij een gedeeltelijke selectie zijn Alles selecteren en Alles deselecteren tegelijkertijd beschikbaar, zowel bij documenten als pagina’s.

## Wijzigingen 0.1.20

- De editor heeft opnieuw een compacte, bereikbare terugpijl. De Android-/browser-terugknop volgt dezelfde schermnavigatie, inclusief dialoogvensters en onbewaarde edits.
- Een update vervangt alleen de app-shell-cache: manifest-ID, host/scope en IndexedDB-database blijven gelijk.
- De documentenlijst wordt hersteld uit bestaande opslagrecords wanneer de index ontbreekt of onvolledig is. Een overgebleven oud concept wordt atomair gemigreerd zonder bestaande documenten te overschrijven.
- Een trage opslag toont een laadstatus, geen lege lijst. Na een opslagfout kun je de opslag opnieuw proberen, inclusief nog niet opgeslagen documenten.
- De browser wordt gevraagd lokale opslag te beschermen tegen automatische opruiming. Toestemming daarvoor verschilt per browser; dit is geen back-up.
- Behoud dezelfde URL, browser en gebruikersprofiel bij updates. Verwijder geen sitegegevens/appgegevens; daarmee kan IndexedDB definitief gewist worden. Een andere host (zoals deeflab.com) deelt de lokale opslag van GitHub Pages niet. Exporteer belangrijke scans vooraf.

## Wijzigingen 0.1.19

- Selecteer meerdere documenten en verwijder ze in één actie, of exporteer
  de gekozen documenten als afzonderlijke PDF’s (ZIP-download of gezamenlijk
  delen waar het toestel dat ondersteunt) of als één gezamenlijke PDF.
- Selecteer meerdere pagina’s voor gelijktijdige verwijdering. De gewone
  sleep- en pijlbediening blijft beschikbaar buiten de selectiemodus.
- Opslaan of annuleren van wijzigingen aan een bestaande pagina houdt de
  gebruiker in dezelfde editor. Swipe daarna direct naar een andere pagina.
  De terugknop verlaat de editor; nieuwe scans keren na opslaan terug naar de lijst.
- Nieuwe PWA-cacheversie; bestaande lokale documenten blijven behouden.

## Wijzigingen 0.1.18

- Bij meerdere pagina’s kan elke paginategel via de greep met zes puntjes
  worden versleept, ook over meerdere posities en in een tweekolomsweergave.
- De tegel volgt de vinger of muis; de overige tegels schuiven naar hun plek.
  Aan de randen wordt automatisch gescrold. Annuleren herstelt de oude volgorde.
- Na het loslaten wordt de volgorde één keer opgeslagen. De bestaande
  pijltjes, scanbewerking, documentenoverzicht en PDF-export blijven behouden.
- 75 tests, inclusief slepen, annuleren, automatisch scrollen en heropenen.

## Wijzigingen 0.1.17

- Het hoofdscherm is het documentenoverzicht met miniatuur, documentnaam,
  aantal pagina’s en acties voor hernoemen, PDF-export en verwijderen.
- **Nieuw document** opent het bestaande paginaoverzicht; een bestaand
  document openen toont de bijbehorende pagina’s. De terugknop gaat naar
  Documenten. Een naamloos document zonder pagina’s wordt niet bewaard.
- Het oude, enkele concept wordt eenmalig als onafhankelijk document
  gemigreerd in één IndexedDB-transactie. Elke daarna toegevoegde scan
  behoort alleen tot het actieve document; documenten worden niet overschreven
  bij het starten van een nieuw document.
- Documenten blijven lokaal op het toestel. Verwijderen vraagt bevestiging en
  verwijdert uitsluitend het gekozen document.
- **Nieuw document** is verwijderd uit Instellingen.
- Het manifest gebruikt standalone zonder browserbalk (niet fullscreen).
  Bij een oude installatie kan de vorige schermmodus behouden blijven totdat
  de browser de manifest-update verwerkt.
- 72 tests, waaronder gemigreerde documenten, afzonderlijke opslag,
  hernoemen, directe export, verwijderen en herstart met meerdere documenten.

## Wijzigingen 0.1.16

- Het bijgewerkte, aangeleverde Sumpel Scanner-logo met de S wordt gebruikt in de appbalk en op het startscherm.
- Zowel de SVG als de installatie-iconen zijn geregenereerd; versiegebonden URL’s bevorderen het verversen van de cache. De SVG zelf is ongewijzigd overgenomen.

## Wijzigingen 0.1.15

- Het logo in de appbalk heeft vaste afmetingen en wordt gecentreerd, zonder afsnijding.
- De aangeleverde SVG en beide installatie-iconen blijven ongewijzigd.

## Wijzigingen 0.1.14

- Het aangeleverde icoon wordt zowel als installeerbaar app-pictogram als in de app gebruikt.
- Minimal-ui in het manifest; geen geforceerde fullscreen-modus. De systeemnavigatie
  wordt uiteindelijk bepaald door Android en de browser.
- Eenvoudig hamburgermenu met drie horizontale lijnen.
- De appnaam en versie staan gecentreerd onderaan Instellingen.
- Paginatitels zijn niet meer bewerkbaar; opgeslagen namen blijven behouden.
  De foto en het gewone potlood openen nog steeds de pagina-editor.

## Wijzigingen 0.1.13

- De export selecteert automatisch het gekozen papierformaat van de pagina
  (of van alle pagina's als ze hetzelfde formaat hebben). Bij gemengde
  formaten behoudt de optie Origineel de afzonderlijke paginaformaten.
- De PWA gebruikt standalone in plaats van fullscreen, zodat de eigen
  navigatie van Android rechtstreeks bereikbaar blijft. De app benut het
  beschikbare venster en respecteert de systeemranden.
- Eén knop Scannen opent rechtstreeks de camera. Iedere opgeslagen scan
  wordt aan hetzelfde document toegevoegd en toont daarna het overzicht.
- In de preview van opgeslagen pagina's kan de gebruiker links/rechts
  swipen bij 100% zoom. De aangrenzende preview schuift mee met de vinger,
  de overgang loopt vloeiend verder vanaf de loslaatpositie, met
  paginateller. Een tweede vinger annuleert de swipe; ingezoomde beelden
  blijven versleepbaar. Aan het einde van het document is geen wrap-around.
- Naburige previews worden vooraf geladen en al aanwezige JPEG-previews
  hergebruikt. Oudere pagina's worden pas wanneer nodig uit hun bronfoto opgebouwd.
  Er is geen extra grote beeldbewerking bij opslaan; de PDF-kwaliteit
  blijft gebaseerd op de bronfoto.
- Bij onopgeslagen wijzigingen wordt bladeren geblokkeerd tot de gebruiker
  opslaat of annuleert, om onbedoeld verlies of stille opslag te voorkomen.

## Wijzigingen 0.1.12

- Opslaan bewaart de bronfoto, bewerkingsinstellingen en miniatuur rechtstreeks.
  De perspectiefcorrectie, filterverwerking en JPEG-encodering op volle
  resolutie worden niet opnieuw uitgevoerd bij het bewaren. Bij PDF-export
  wordt de pagina uit de bronfoto opgebouwd op de gekozen resolutie.
  Reeds gecodeerde originele JPEG-bestanden worden hergebruikt.
- De lokale opslag wordt afgerond voordat de app meldt dat een pagina bewaard
  is. In de browser zonder lokale opslag verschijnt een waarschuwing.
- De randdetectie controleert of het gebied net binnen een kandidaat-rand
  dezelfde kleurkarakteristiek heeft als het centrale papier. Hierdoor
  wordt de buitenrand van een vel op een houten tafel verkozen boven een
  donkere voorwerprand verder weg, ook bij sterkere schaduwen.
- In handmatige scanmodus analyseert de app pas de genomen foto. In
  automatische scanmodus blijft de live detectie actief; na de opname
  controleert de app de daadwerkelijke foto opnieuw.
- Getest: 64 automatische tests, inclusief een synthetische reproductie
  van een schrift met rasterlijnen en laptoprand, opslag zonder
  extra grote beeldbewerkingen en PDF-uitvoer in de drie kwaliteitsmodi.
  Het aangeleverde screenshot is lokaal gebruikt voor controle maar
  niet opgenomen in deze openbare projectbestanden.

## Wijzigingen 0.1.11

- De crop bepaalt de beeldverhouding; het gekozen A-formaat bepaalt alleen
  het papier. De inhoud wordt proportioneel gecentreerd met witte ruimte.
  Er is geen extra uitsnijding of kunstmatige vergroting van de bronpixels.
  De resolutielimieten blijven behouden, en de verbeterfilters behandelen
  enkel het beeld binnen de opvulling.
- Het PDF-bestand gebruikt exacte ISO-pagina-afmetingen en schaalt het beeld
  proportioneel. Oudere A-formaatpagina's worden bij bewerking of PDF-export
  opnieuw uit de oorspronkelijke foto opgebouwd.
- Tijdens live cameragebruik verschijnt geen kader. Het automatisch gevonden
  kader verschijnt pas bij de genomen foto. De interne automatische opname
  blijft gewoon werken.
- Naast de vier hoeken zijn ook alle vier zijden versleepbaar, herkenbaar aan
  hun langwerpige handvatten. Een zijde blijft parallel en kan niet door een
  tegenoverliggende zijde worden gesleept. Pinchen blijft de zoom bedienen.
- Getest: 61 automatische tests, waaronder verhoudingen van afwijkende
  crops, witte opvulling, filters, PDF-afmetingen, zijdelingse
  verplaatsingen, hoekbediening en pinchen. Een afzonderlijke PDF-rendering
  met PyMuPDF bevestigt de fysieke A4-afmetingen, witte marge en behoud van
  de verhoudingen.

## Wijzigingen 0.1.10

- Randdetectie en uitsnijden zijn vrij van papiersjablonen. Tijdens de
  hoekbewerking is er geen formaatkeuze. Na bevestiging verschijnt de
  formaatkeuze in het verbeterscherm. Nieuwe scans gebruiken standaard
  Origineel; de oude standaard A4 wordt bij de update eenmaal naar Origineel
  omgezet. Een voorkeur kan opnieuw worden ingesteld na het uitsnijden.
- Annuleren in de crop-editor gaat zonder bevestigingsdialoog naar het vorige
  scherm: de camera, het overzicht bij foto-import, of het verbeterscherm
  bij opnieuw uitsnijden. Eerder opgeslagen pagina's blijven behouden.
- De knop Scannen opent bovenaan een keuzemenu met Eén pagina en Meerdere
  pagina's. De eenvoudige meerpagina-modus heropent de camera na elke
  opgeslagen pagina. De terugpijl voltooit de reeks; alle pagina's staan in
  het bestaande overzicht. Er is nog geen aparte documentgroepering.
- Een tik op de foto in het overzicht opent dezelfde bewerking als het potlood.
- Origineel vervangt Geen formaat. In PDF-export betekent Origineel dat
  het opgeslagen formaat van iedere pagina behouden blijft. Er is geen
  dubbele optie Origineel. De PDF-resolutie en kwaliteit uit 0.1.9 blijven.
- Tests voor vier niet-A4-vormen en de werkelijke HTML-navigatie, menu,
  annuleren, vrije crop, voorinstelling na crop, meerpagina-opname, thumbnail
  en PDF-formaat. Mobiele weergave en camera zijn niet op een echte telefoon getest.

## Wijzigingen 0.1.9

- De camera vraagt een videostream aan tot de gewenste 3840 × 2880 pixels
  (niet verplicht; het toestel bepaalt de werkelijke resolutie).
  Waar mogelijk neemt ImageCapture een echte foto op in hoge resolutie.
  Als dit mislukt, te lang duurt of minder pixels oplevert, wordt het
  reeds opgenomen videoframe gebruikt. Bij een echte foto worden de oorspronkelijke
  randen opnieuw herkend, omdat de beeldhoek of oriëntatie kan verschillen.
- Foto's worden tot 4400 pixels lange zijde bewaard. Een geschikte originele
  JPEG blijft behouden zonder extra JPEG-compressie. De live detectie blijft
  werken met slechts 320 pixels en het snelle bewerkingsvoorbeeld met 1800.
- Hoog exporteert rechtstreeks vanuit de bron en rechtzetten tot 3508 pixels
  (circa 300 dpi op A4), niet vanuit de eerder opgeslagen werkversie.
  Normaal blijft op maximaal 1750 pixels en Compact op 1150 pixels.
  De bron wordt niet kunstmatig opgeblazen. Na export verschijnen de werkelijke
  pixelafmetingen en dpi, plus een waarschuwing bij onvoldoende bronresolutie.
- Test met dezelfde synthetische bron: een PDF van 1237 × 1750 px (150 dpi)
  en een PDF van 2480 × 3508 px (300 dpi), beide exact A4. De kleine letters
  zijn zichtbaar scherper bij Hoog. Een oude bron van 1400 pixels levert
  geen extra resolutie op. Alle 46 automatische tests zijn geslaagd.
- Hogeresolutie-opname is afhankelijk van browser en camera; dit is nog niet
  op een echte Android-telefoon getest. Hoge kwaliteit kan meer tijd en
  opslag vragen. Gebruik een nieuwe opname om deze verbetering te testen.

## Wijzigingen 0.1.8

- Zwart-wit gebruikt een zachtere, continue contrastcurve in plaats van het
  dichtdrukken van middengrijze tonen. Grijze tabelkoppen blijven grijs, donkere
  tekst blijft herkenbaar en fijne letters/lijntjes worden niet extra verdikt.
  De ruimere achtergrondschatting beperkt het ophelderen van gedrukte vlakken.
- Auto maakt lichte, weinig verzadigde papierzones iets witter zonder
  stempels en duidelijke kleuren te neutraliseren.
- Zoompercentage bovenaan beide voorbeeldschermen tijdens het pinchen,
  en gedurende 800 ms na loslaten; 100% is de oorspronkelijke startweergave.
- Voorbeeld van gecorrigeerde pagina maximaal 1800 in plaats van 1280 pixels;
  hogere JPEG-kwaliteit voor de lokale schermweergave. Exportresoluties blijven
  gelijk. De originele bron wordt nog steeds bewaard.
- Oudere Auto- en Zwart-wit-scans worden opnieuw gefilterd bij bewerken en
  opslaan of bij PDF-export. Geen cloud-AI of OCR toegevoegd.
- 39 automatische tests geslaagd; de nieuwe filters zijn bovendien visueel
  vergeleken op een synthetisch formulier met grijze tabelkop en schaduw.
  Cameraprestaties en scherpte op een werkelijk toestel moeten nog getest worden.

## Wijzigingen 0.1.7

- A4 standaard; A0–A6 of Geen formaat instelbaar per pagina en als
  standaard in Instellingen. Perspectiefcorrectie gebruikt de gekozen verhouding.
  Liggende en staande oriëntatie worden automatisch bepaald.
- PDF-export met exacte fysieke pagina-afmetingen, zonder toegevoegde marge.
  Bij Geen formaat blijft de gemeten scanverhouding behouden en is de langste
  PDF-zijde 297 mm. Ook gemengde paginaformaten zijn mogelijk.
- Compacte onderste knoppen Foto en Pagina scannen; individuele PDF-knop op elke
  paginakaart en PDF alle voor een document met meerdere pagina's.
- Tik op de paginanaam om deze te wijzigen. De documentnaam blijft bewerkbaar.
- Zwart-wit gebruikt een doorlopende grijswaardencorrectie in plaats van een
  harde drempel, voor beter behoud van fijne en lichte tekst en lijnen.
- Bestaande scans behouden hun originele foto en worden indien nodig opnieuw
  gecorrigeerd bij het bewerken of exporteren. Alle 36 automatische tests slagen.

## Wijzigingen 0.1.6

- Herstel van het opstartprobleem bij een ontbrekende of achtergebleven
  JavaScript-map. De volledige runtime, CSS en beeldverwerkingsworker zijn
  opgenomen in index.html, onafhankelijk van de oude js/v015-map.
- De werkelijke versie wordt getoond na initialisatie; bij een opstartfout
  verschijnt een herlaadknop. Trage lokale opslag blokkeert de app niet eindeloos.
- De versie 0.1.5-scanfunctionaliteit blijft behouden. Bronmodules blijven
  onderhoudbaar in js/. Met build.mjs wordt de standalone index gebouwd.
- De daadwerkelijk geleverde HTML-runtime is uitvoerend getest in een
  gesimuleerde browseromgeving, inclusief instellingen, foto kiezen en
  het camerascherm. Een echte Android-test is nog nodig.

## Wijzigingen 0.1.5

- Beide previews gebruiken een zelfstandig, echt bitmap-element: de reeds
  aanwezige broncanvas is onmiddellijk zichtbaar. Zodra een JPEG is gedecodeerd
  vervangt een native IMG de canvas. De uitsnijhoeken en loep worden apart
  getekend; het filtervoorbeeld gebruikt geen extra weergavecanvas.
- Native touchstart/touchmove/touchend met uitgeschakelde browsergebaren in
  beide beeldruimtes; pinch, pan en handmatige hoekcorrectie blijven gescheiden.
- Vergrootglas met diameter tot 72% van de schermbreedte (max. 290 CSS-pixels).
- Versie zichtbaar op het startscherm; unieke runtime-map js/v015 voorkomt
  vermenging met gecachte modules uit oudere versies.
- Randdetectie combineert buitencontouren met rechtstreeks zoeken naar
  doorlopende lijnen, controleert helderheidsverschillen verder van de rand
  om gedrukte kaders te negeren en zoekt zwakkere onderbroken randen.
  Randen vlak tegen de foto worden niet als veilige automatische opname beschouwd.
- Bij twee aangeleverde verlaagde-resolutie camera-screenshots is het eerste
  buitenkader veel vollediger gevonden; het binnenkader in het tweede voorbeeld
  is afgewezen. Deze persoonlijke beelden zijn niet in de distributie opgenomen.
- Alle 30 tests geslaagd; de beeldverwerking en JPEG's zijn ook lokaal getest.
  Een daadwerkelijke Android/PWA-browsertest is nog niet uitgevoerd.

## Wijzigingen 0.1.4

- Eén beeldweergave die de echte afmetingen van de werkruimte gebruikt voor
  uitsnijden en verbeteren; de canvas-resolutie is onafhankelijk van
  de CSS-afmetingen, ook op schermen met hoge pixeldichtheid.
- Beide beeldschermen vullen de beschikbare ruimte en ondersteunen pinch
  met twee vingers en verschuiven. De drie losse zoomknoppen zijn verwijderd;
  de uitsnijhoeken blijven ongewijzigd tijdens zoomen.
- De gecorrigeerde scan verschijnt direct; de gekozen filter wordt daarna
  toegepast. De loep is groter en vergroot tot 8× ten opzichte van de preview.
- Gevoeligere herkenning van zwakke paginaranden, inclusief een test met vier
  grijswaarden verschil. Donkere schaduwen worden nog steeds afgewezen.
- 27 geautomatiseerde tests geslaagd; geen daadwerkelijke mobiele
  browsertest mogelijk in de beschikbare testomgeving.

## Wijzigingen 0.1.3

- Aparte schermvullende uitsnij-editor zonder header; extra zoomknoppen,
  verschuifbare foto en grotere 5×-loep.
- Gebruik van recente camerahoeken zonder tweede automatische detectie.
  Zonder recente hoeken verschijnt de foto eerst; randdetectie loopt op de
  achtergrond en overschrijft geen handmatige aanpassingen.
- Snellere flood-fill en perspectiefcorrectie; overdracht van pixelbuffers
  zonder extra kopie. Na bevestigen wordt alleen het schermvoorbeeld (max.
  1280 pixels lange zijde; kleinere bronnen worden niet vergroot) rechtgezet.
  Volledige bron en correctie tot 2600 pixels blijven behouden bij opslaan.
- Preview wordt rechtstreeks op canvas getekend in plaats van een extra
  JPEG encode/decode. Opslaan kan nog enige verwerkingstijd vragen.
- Versiegebonden cache-URL's om gemengde versies van oude en nieuwe JavaScript
  te vermijden bij updates. De nieuwe mobiele schermweergave en timings
  zijn nog niet op een echte telefoon geverifieerd.

## Wijzigingen 0.1.2

- Installeerbare fullscreen-PWA met installatieknop op het startscherm en in
  Instellingen; fallback naar instructies waar een installatieprompt ontbreekt.
- Uitsnijkader vult de schermruimte tussen header en bedieningsknoppen en zoomt
  op de gevonden pagina. Uitzoomen behoudt de oorspronkelijke uitsnijhoeken.
- Gevoeligere randdetectie voor licht papier op een lichte tafel: zwakke
  randen, kleurverschillen en geleidelijke lichtvariaties; afwijzing van
  donkere schaduwen blijft behouden.
- Nieuwe service-worker-cacheversie. Mobiele installatie, camera en visuele
  indeling moeten nog op een daadwerkelijk toestel worden getest.

## Wijzigingen 0.1.1

- Detectie van lichte papieren documenten met controle van de helderheid binnen
  en buiten de contour; donkere schaduwvlakken worden afgewezen.
- Grotere uitsnij- en filtervoorbeelden met compactere bedieningsknoppen.
- Automatische opname wacht op stabiele, voldoende zekere paginaranden.
- Nieuwe service-worker-cacheversie; bestaande lokale scans blijven behouden.
- De actuele update is nog niet op een echte smartphone getest.

## Kernalgoritmes zelf testen

Optioneel, op een computer met Node.js 18 of nieuwer, in de map sumpel-scan:

```bash
npm test
```

Dit gebruikt uitsluitend de ingebouwde Node.js-testmodule; er hoeven geen
npm-pakketten geïnstalleerd te worden.

## Wijzigingen 0.1.27 — delen met één tik

- PDF/ZIP wordt automatisch voorbereid op het exportscherm. Delen en Download worden actief zodra het bestand klaar is.
- Bij wijziging van kwaliteit, formaat of groepering wordt alleen het actuele resultaat gebruikt; een nieuwe bestandsnaam vraagt geen nieuwe beeldbewerking.
- De deelknop opent meteen het systeemeigen deelvenster. Opslag van documenten blijft ongewijzigd.


## Wijzigingen 0.1.28 — lokale OCR en experimentele digitale heropbouw

- PDF-type Standaard behoudt de bestaande scanexport. Doorzoekbaar voegt
  een onzichtbare, gepositioneerde tekstlaag toe. Heropgebouwd normaliseert
  lichte papierachtergronden, vervangt geschikte woorden met echte Helvetica-
  tekst en zet lange, dunne, donkere lijnen om in vectorvormen. Het overige
  beeld wordt bewaard, inclusief cijfers, gekleurde markeringen, handschrift,
  logo's en onzekere herkenning. Een originele scan blijft altijd ongewijzigd.
- Heropbouw is geen verliesvrije reconstructie en OCR is nooit foutloos.
  Controleer de PDF op tekst en visuele details. Bij onvoldoende herkenbare
  tekst of een niet-papierachtige pagina wordt de scan behouden. Lettertypen,
  lijndiktes en exacte vormgeving kunnen afwijken; grootte is niet gegarandeerd.
- De lokale Tesseract.js-engine en taaldata staan in de map ocr/. De eerste
  versie bevat de Engelse Latin-script taaldata, zonder woordenboekcorrecties,
  en nog geen specifiek Nederlands, Frans of Duits model. OCR kan daardoor
  minder nauwkeurig zijn bij deze talen. Geen scans gaan naar een server.
- Alle bestanden in ocr/ moeten met dezelfde mapstructuur worden gepubliceerd.
  De OCR-bestanden worden los van de app-shell gecachet. De documentmap,
  database en manifest-identiteit blijven identiek; wacht op de automatische
  update in plaats van websitegegevens te wissen.


## Wijzigingen 0.1.29 — knoppenbalk binnen de zichtbare schermhoogte

- De schermhoogte volgt de gemeten visual viewport, ook bij draaien, heropenen
  en toetsenbordwisselingen. Op Android wordt zo nodig een ontbrekende
  navigatie-inset gereserveerd, zonder een bestaande safe-area dubbel te tellen.
- Documenten, pagina's en PDF-instellingen scrollen in een zelfstandig
  inhoudspaneel. De onderste acties blijven in de zichtbare app-shell.
  Sleepvolgorde gebruikt hetzelfde scrollpaneel.
- Camera, crop en verbetering blijven binnen de werkelijke beschikbare hoogte.
- OCR-assets, opgeslagen scans, documentmap en manifest-identiteit zijn niet
  gewijzigd.


## Wijzigingen 0.1.30 — zonder verplichte mapverbinding

- De aanpak van 0.1.26–29 is aangepast: IndexedDB en de vaste lokale
  herstelopslag zijn opnieuw de primaire, lokaal beschikbare documentbibliotheek.
  Geen maptoestemming nodig bij normaal opstarten, scannen, bewerken of exporteren.
- Een bestaande externe-only documentmap wordt eenmalig ingelezen, inclusief
  volledige originele foto’s en eventuele openstaande schrijfacties.
  Als Android de machtiging heeft ingetrokken, kan daarvoor één laatste
  verbinding via de systeemdialoog nodig zijn. De bestanden blijven in de map staan.
- De telefoonmap is daarna een optionele reservekopie. Via Instellingen kan de
  gebruiker de reservekopie bijwerken of een bestaande map terugkoppelen.
  Wanneer de toestemming aanwezig is, worden nieuwere revisies en verwijderingen
  automatisch verwerkt. Een mislukte externe schrijfactie blokkeert geen lokale
  bewaring meer. Het handmatig verwijderen van een reservekopiebestand verwijdert
  het lokale document niet; bij volgende synchronisatie wordt het opnieuw gekopieerd.
- Wis geen sitegegevens en verwijder de app niet om een update op te halen.
  Browseropslag is niet beschermd tegen expliciet wissen van sitegegevens.
  Een niet bijgewerkte externe reservekopie kan achterlopen, ook bij verwijderingen.
- Geen wijziging in bestandsformaat, IndexedDB-naam, manifest-identiteit, OCR of camera.

 
## Wijzigingen 0.1.31 — nauwkeuriger uitsnijden en vouwschaduwen verminderen
 
- De automatische randdetectie op de genomen foto controleert de vier
  gevonden zijden opnieuw op maximaal 1000 pixels (320 pixels voor de
  eerste detectie). De nieuwe controle gebruikt aanhoudende helderheids-
  en kleurverschillen langs de papiergrens. Bij voldoende bewijs volgt
  een minimale veiligheidsmarge binnen de papierrand; bij onvoldoende
  bewijs blijft die zijde ongewijzigd. Geen vaste A4-verhouding en geen
  aanpassing van handmatig gekozen hoeken.
- Auto gebruikt nu naast de grove verlichtingskaart een fijnere kaart,
  die een abrupte overgang (bijvoorbeeld een diagonale vouwschaduw)
  lokaal volgt. De tooncurve maakt de achtergrond egaler en behoudt
  contrast in fijne ruitjes, dunne tekst, grijze vakken en gekleurde pen.
  Het is schaduwcorrectie, geen geometrische reparatie van papierplooien.
- Origineel, Grijs en Zwart-wit behouden hun huidige werking. De originele
  foto en bewerkingsgegevens worden niet overschreven; oudere Auto-scans
  kunnen opnieuw worden weergegeven/geëxporteerd met de nieuwe filter.
  Voor een oude uitsnijding kan de gebruiker opnieuw Randen kiezen.
- Geen wijziging in opslag, reservekopieën, maptoegang, OCR, PDF-indeling
  of manifest-identiteit. De live camera gebruikt dezelfde snelle detectie.

 
## Wijzigingen 0.1.32 — gerichte vouwcorrectie en lege documenten
 
- Auto corrigeert nu ook smalle vouwschaduwen die niet zichtbaar zijn in de
  grove verlichtingskaart. Een afzonderlijke analyse zoekt naar een
  langgerekte, asymmetrische helderheidsovergang met geleidelijke uitloop.
  De correctie volgt de schaduwstrook en overbrugt onderbrekingen wanneer
  twee gelijkgerichte delen de voortzetting ondersteunen. Een drukregel
  of vlak met twee scherpe zijden voldoet niet aan deze criteria.
- Bestaande Auto-scans kunnen opnieuw worden weergegeven/geëxporteerd uit
  de originele foto; de handmatige uitsnijding en andere filters blijven
  behouden. Het betreft een lichtcorrectie, geen fysieke deformatie van
  het blad. Een uitzonderlijke plooi kan nog restschaduw vertonen.
- Na het verwijderen van de laatste pagina (ook bij meervoudige selectie)
  wordt het document zelf verwijderd; de app keert terug naar Documenten.
  Nieuwe lege documenten worden niet opgeslagen, ook niet met een naam.
  Bij herstel van de bibliotheek worden oudere lege documenten pas
  verwijderd nadat het opgeslagen paginabestand en de revisie gecontroleerd
  zijn. Documenten met echte pagina's blijven behouden.
- Gebruik voor verwijdering dezelfde bestaande lokale tombstone/backup-
  logica, zodat verwijderde documenten niet uit reservekopieën terugkomen.
  Geen wijziging in bestandsformaat, maprechten of opslaglocatie.
