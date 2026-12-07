# ioBroker.smartview

**SmartView** – Visualisierung für Handy und Touch-PC: Kacheln und Grundrisse direkt in der App
einrichten, Live-Werte, Kameras aus dem livecam-Adapter, Klingel mit „Tür öffnen“ und
Push-Mitteilungen aufs iPhone (auch außerhalb des WLANs). Dieselbe Seite passt sich an: am Handy
Reiter unten, am großen Bildschirm Seitenleiste.

## Installation

```
iob url https://github.com/andreaslampl/ioBroker.smartview
```

Instanz anlegen, dann SmartView über den Link der Instanz (Weltkugel) öffnen:

| Adresse | Wofür |
| --- | --- |
| `http://<ioBroker-IP>:8098/` | Touch-PC, VIS-2 (HTML-Widget/iframe), schnell ausprobieren |
| `https://<ioBroker-IP>:8099/` | iPhone-App mit Mitteilungen (Zertifikat nötig, siehe unten) |
| `http://<ioBroker-IP>:8098/zertifikat` | Anleitung und Download des Zertifikats |

## Einrichten

Oben rechts **✎** antippen:

- **+ Seite** – Name, Symbol und Art: **Kacheln**, **Liste** oder **Grundriss**.
- **+ Kachel** – Art wählen, Beschriftung, Datenpunkt mit **📂 Auswählen** (Objektbaum mit Suche),
  Symbol, Größe, und ob die Kachel überall, nur am Handy oder nur am Touch-PC erscheint.
- Kachel antippen = bearbeiten, ◀ ▶ verschieben, Kopieren, Löschen.
- **Handy-Reihenfolge:** Am Handy (Bearbeiten-Modus, Kachel am Griff ziehen) verschobene Kacheln ändern nur die
  Reihenfolge am Handy – Touch-PC und Browser bleiben, wie sie sind. Zurücksetzen im Seiten-Dialog.
- **Größe:** Jede Kachel startet in ihrer Standardgröße. Im Bearbeiten-Modus am Griff **◢** unten rechts ziehen
  (Spalten × Reihen) oder im Kachel-Dialog „Breite“ / „Höhe“ wählen; „Standard“ stellt sie zurück. Am Handy wird
  eine Kachel nie breiter als der Bildschirm.
- **Frei platzieren:** ✎ → Seite bearbeiten → „Kacheln frei platzieren (Raster)“ und Spaltenzahl. Dann Kachel auf
  ein leeres Feld ziehen (Lücken bleiben) oder auf eine andere Kachel (die beiden tauschen). Am Handy stehen die
  Kacheln einfach untereinander, in der Reihenfolge Zeile für Zeile.
- Verschieben am einfachsten über den **Griff ⠿** (blaues Feld an jeder Kachel im Bearbeiten-Modus): anfassen und
  ziehen, mit Finger oder Maus.
- Verschieben geht auch direkt: Kachel oder Listeneintrag mit der Maus ziehen bzw. mit dem Finger
  kurz halten (ca. ½ Sekunde) und dann ziehen; danach „Speichern“.
- **⚙ Allgemein & Mitteilungen** – Titel, Design, Klingel, Push-Regeln.
- **Speichern** – alle Geräte zeigen sofort die neue Ansicht.

Wenn alles fertig ist, kann man in den Instanz-Einstellungen **„Bearbeiten in der App erlauben“**
ausschalten.

### Kachel-Arten

| Art | Datenpunkte | Bedienung |
| --- | --- | --- |
| Schalter / Taster | Schalten, optional Rückmeldung (z. B. KNX-Status) | antippen = ein/aus |
| Dimmer | Helligkeit 0–100, optional Ein/Aus, Rückmeldung | antippen = ein/aus, Schieberegler |
| Saug- / Mähroboter | jede Marke: Zustand, Akku, Fehler, Tasten; Vorlagen für dreame, husqvarna-automower und roomba (iRobot) | antippen = Start / Pause / Heim, Bereiche, Karte (siehe unten) |
| Farblicht / RGBW | Ein/Aus, Helligkeit, Farbe (z. B. Shelly RGBW), optional KNX-Taster | antippen = Farben, Farbwechsel, Helligkeit (siehe unten) |
| Rollladen | Position, optional Stopp, Rückmeldung; „100 % = geschlossen“ für KNX | ▲ ■ ▼, antippen = Schieberegler |
| Anzeige | beliebiger Wert mit Einheit, Texte (`true=Offen;false=Zu`), rot hervorheben | antippen = Details |
| Taste | schreibt einen festen Wert (Szene, Tor-Impuls), optional mit Rückfrage | antippen |
| Heizung / Raumregler | Sollwert, optional: Rückmeldung Sollwert, Raumtemperatur, Luftfeuchte, Betriebsart + Rückmeldung, Heizt/Stellgröße, Fenster | antippen = − / +, Betriebsart umschalten |
| Kamera | Kamera aus dem livecam-Adapter | antippen = Vollbild |
| Link | andere Webseite (z. B. Sonos-Radio, Kamerawand) | antippen = öffnet sie |
| Seite öffnen | – (Menü-Knopf für eine SmartView-Seite) | antippen = wechselt zur Seite |
| Mehrere Werte | bis zu 8 Datenpunkte mit Bezeichnung (z. B. Helligkeit Ost/West, 3 Temperaturfühler) | antippen = groß anzeigen |
| Fensterübersicht | pro Fenster Name, Magnetkontakt (true = offen), optional Kipp-Kontakt und „umgekehrt“ | geschlossen (grün) / gekippt (orange) / offen (rot) mit „seit …“; oben die Anzahl offener Fenster |
| HTML-Anzeige | Datenpunkt mit HTML-Text, z. B. eine Tabelle aus einem Skript (wie das VIS-Widget „Basic HTML“; dort steht er als `{datenpunkt}`) | aktualisiert sich live; Bilder des web-Adapters (VIS-Symbole) werden über SmartView geladen; Größe „groß“ = volle Breite |
| Webradio | Sender-Datenpunkt eines Raums aus sonos-radio (Rest ergänzt sich), optional weitere Räume | antippen = Senderknöpfe, Stopp, Lautstärke (siehe unten) |
| Fensterkontakt | Kontakt (true = offen), optional zweiter / Kipp-Kontakt | rot = offen, orange = gekippt; im Lageplan optional nur sichtbar, wenn nicht zu |
| Luftentfeuchter / Klimagerät | Ein/Aus, optional Sollwert, Ist-Feuchte / -Temperatur, Betriebsart, Lüfter, Störung / Tank voll | antippen = Ein/Aus, Soll − / +, Betriebsart, Lüfter, Zeitschaltuhr |
| Lüftung | Stufen über geschaltete Kontakte, Sperre (Außentemperatur / Heizungspumpe), Automatik nach Luftqualität | antippen = Aus / Stufen / Automatik / Stoßlüften, Zeitschaltuhr |
| Haus verlassen | – (nutzt die anderen Kacheln) | antippen = Übersicht + offene Fenster, „Haus verlassen“ schaltet (siehe unten) |
| Wetter | Ort (Suche nach Namen) oder Standort von ioBroker, optional eigene Außentemperatur | jetzt + nächste Tage; antippen = 24 Stunden, 7 Tage, Wind, Sonne (siehe unten) |
| Wallbox | Wallbox-Instanz (versicharge) und Energie-Instanz, oder Datenpunkte selbst | antippen = Lademodus, Details (siehe unten) |
| Überschrift | – | – |

Kontakte, Bewegungsmelder und Alarme zeigen automatisch „Offen/Zu“, „Bewegung/Ruhe“ bzw.
„Alarm/OK“ (nach der Rolle des Datenpunkts). Werte mit Texten im Objekt (z. B. 0 = Unscharf)
erscheinen als Text.

### Mehrere Datenpunkte, Ein-/Ausschaltverzögerung, automatisch aus

Bei **Schalter**, **Dimmer** und **Rollladen** im Kachel-Dialog:

- **Weitere Datenpunkte** – bekommen denselben Befehl (mehrere Lichter, Steckdosen oder Rollläden mit einer Kachel;
  auch über Zeitschaltuhr, „Haus verlassen“ und Wind-/Regenschutz).
- **Einschaltverzögerung / Ausschaltverzögerung** (Sekunden, Schalter und Dimmer) – der Befehl wird erst später
  ausgeführt, die Kachel zeigt „⏱ Ein in 0:30 min“. Ein neuer Befehl bricht das Warten ab.
- **Automatisch aus nach** (Minuten) – Treppenhauslicht: nach dem Einschalten wieder aus.
- **Senden** (Schalter): normal (Ein = true, Aus = false), **nur true** (Stromstoß-Relais, Umschalt-Objekte), **nur false**
  oder **Taster** (drücken = true, loslassen = false; mindestens „Taster: mindestens gedrückt“, Standard 0,5 s). Mit
  Rückmelde-Datenpunkt zeigt die Kachel Ein/Aus und sendet nichts, wenn es schon so ist (z. B. Zeitschaltuhr „Ein“).

Das läuft im Adapter, also auch ohne offene Seite.

### Mehrere Einträge in einer Kachel (Zentralfunktionen, Szenen)

Schalter, Rollo und Taste haben „Weitere Einträge“: z. B. *Licht Zentral Aus*, *EG Zentral Aus*, *OG Zentral Aus* in
**einer** Kachel. Ein Tipp öffnet eine Liste mit allen Einträgen, jeder mit eigenen Tasten (Ein/Aus, Taster, Auf/Stopp/Ab,
Auslösen). Die Felder oben in der Kachel sind Eintrag 1 (leer lassen, wenn nur die Liste gebraucht wird). Pro Eintrag
einstellbar: Rückmeldung, beim Schalter „Senden“ (nur true / nur false / Taster), beim Rollo Stopp, bei der Taste der Wert.
Zeitschaltuhr: pro Schaltzeit ankreuzen, welche Einträge geschaltet werden (einer oder mehrere). Wind-/Regensperre gilt nur
für die eigenen Rollläden der Kachel. Auch die Taste-Kachel hat jetzt eine Zeitschaltuhr (z. B. Szene jeden Abend).

### Jalousien / Rollläden

Datenpunkt: Position in % oder ein Auf/Ab-Objekt (true/false, z. B. KNX 1-Bit: false = auf, true = ab).
Sind Auf und Ab vertauscht, den Haken **„Auf/Ab umdrehen“** setzen.
Stimmt Auf/Ab, aber die **Prozent** sind verkehrt (z. B. 100 % = offen, 0 % = zu), zusätzlich den Haken
**„Prozent umdrehen (0 % ↔ 100 %)“** setzen – er dreht nur die Position in % um (Anzeige, Schieber, Zeitschaltuhr,
Wind-/Regenschutz, Apple Home), das Auf/Ab-Objekt bleibt unberührt.

**Markise und Wind-/Regenschutz:** Unter „Art“ Markise wählen (Knöpfe Einfahren/Ausfahren). Optional
**Windalarm** (true/false oder Windgeschwindigkeit mit Grenzwert) und **Regenalarm**: Kommt ein Alarm, fährt
der Adapter die Markise bzw. den Rollladen selbst in die sichere Position (Auf/Einfahren, Ab oder nur sperren)
– auch wenn kein Gerät offen ist. Solange der Alarm ansteht und danach noch die eingestellte **Sperrzeit**
(Sekunden oder Minuten) gehen keine Befehle durch, auch keine Zeitschaltuhr. Die Kachel zeigt 🔒 mit Grund
bzw. Restzeit.

### Saug- und Mähroboter (jede Marke)

Kachel-Art **„Saugroboter / Mähroboter“**. Bei **Dreame**, **Roborock**, **iRobot** oder **Husqvarna Automower** im Feld „Roboter“ das Gerät
wählen (Liste aus den installierten Adaptern) – beim Übernehmen füllt SmartView Zustand, Akku, Fehler, Tasten (Start,
Nach Plan, Pause, Parken …), Texte und bei Husqvarna die Arbeitsbereiche („Mähen: Vorgarten“) selbst aus. Andere Marken:
„keiner“ und die Felder selbst wählen.

**Sperrzonen und „Fehler quittieren“** (Husqvarna) brauchen den erweiterten Adapter
`iobroker url https://github.com/andreaslampl/ioBroker.husqvarna-automower` (0.6.0-beta.13): danach die Kachel einmal
öffnen und speichern – die Sperrzonen erscheinen als Schalter im Bedienfenster, „Fehler quittieren“ bei einem Fehler.

Karte im Bedienfenster:

- **iRobot (roomba-Adapter)** – die Karte der laufenden Reinigung kommt als Bild (`missions.current.mapImage`, Art „Kartenbild
  aus einem Datenpunkt“, wird mit der Vorlage gesetzt). Der roomba-Adapter zeichnet sie nur, wenn bei ihm das Paket `canvas` läuft.
- **Roborock (roborock-Adapter)** – die Karte kommt als Bild (`map.mapBase64`, wird mit der Vorlage gesetzt). Jeder Roboter
  des Roborock-Kontos steht einzeln in der Auswahl. **Räume:** Beim Übernehmen holt SmartView die Räume aus dem Adapter
  (nach Etagen). Im Bedienfenster Räume antippen (mehrere gehen) und „… Räume reinigen“. Neue Räume / umbenannte Räume:
  Kachel einmal neu übernehmen. Gereinigt werden nur Räume der Etage, auf der der Roboter gerade steht.
- **Räume bei Dreame** (dreame-Adapter 0.4.12 oder neuer) genauso: Räume antippen und „… Räume reinigen“. Bei mehreren
  Karten (Etagen) stellt SmartView die richtige Karte selbst ein; der Roboter muss auf dieser Etage stehen.
- **iRobot**: Der roomba-Adapter kann keine einzelnen Räume reinigen – nur Start, Pause, Station und Stopp.
- **Kartenseite eines Adapters** – Dreame: die Live-Karte des dreame-Adapters (`web:/dreame/?did=…`, kommt mit der
  Vorlage; im dreame-Adapter „Get Map“ einschalten). Läuft der web-Adapter nur mit http, SmartView aber mit https
  (iPhone-App), zeigt das Fenster einen Link „Karte groß öffnen“ statt der eingebetteten Karte. Abhilfe: eine **zweite
  web-Instanz** mit HTTPS anlegen (z. B. Port 8443, „Verschlüsselte Verbindung (HTTPS)“; web 8 nimmt die acme-Zertifikate automatisch, Aufruf über den DuckDNS-Namen) – SmartView nimmt sie
  in der https-App automatisch, die bisherige http-Instanz (VIS) bleibt unverändert.
- **Kartenbild aus einem Datenpunkt** – für Adapter, die ein Bild liefern.
- **GPS auf eigenem Bild** – Automower: Gartenbild hochladen (z. B. Google-Maps-Satellit, Norden oben), zwei weit
  auseinander liegende Stellen antippen und ihre Koordinaten eingeben (Google Maps: Rechtsklick → oberste Zeile kopiert
  sie; steht der Mäher in der Station, wird seine Position vorgeschlagen). Danach: Mäher als Punkt mit Spur.

### Auto (jede Marke)

Kachel-Art **„Auto“**: im Feld „Auto“ das Fahrzeug wählen (Liste aus vw-connect, tesla-motors, bmw, mercedesme, renault,
bluelink, skodaconnect …). Beim Übernehmen sucht SmartView die Datenpunkte selbst: Akku, Reichweite, Laden,
Ladeleistung, Stecker, Ziel-Ladestand, verriegelt, km-Stand, Position und Zeit der Daten – fehlende selbst wählen.
Kachel: Akku mit Balken, Reichweite, „lädt 10,8 kW“; Fenster: alle Werte, „📍 Wo steht das Auto?“ (OpenStreetMap)
und – nur wenn der Adapter das Auto steuern kann – Klima / Laden ein-aus. VW ID: seit Juni 2026 liefert vw-connect
die Daten über das EU-Data-Act-Portal (nur lesen, etwa alle 15 min, wenn das Auto aktiv ist).

### Farblicht (RGBW, z. B. Shelly) mit KNX-Taster

Datenpunkte des Shelly-Adapters:

| | Shelly Plus RGBW PM | Shelly RGBW2 |
| --- | --- | --- |
| Ein/Aus | `…RGBW0.Switch` | `…lights.Switch` |
| Helligkeit | `…RGBW0.Brightness` | `…lights.gain` |
| Farbe (Text) | `…RGBW0.Color` | `…lights.rgbw` |
| Weiß-Kanal | `…RGBW0.White` | `…lights.white` |

Statt der Farbe als Text gehen auch einzelne Kanäle (Rot / Grün / Blau, z. B. ein KNX-RGB-Aktor mit 0–100 %).

**Farben zum Blättern** (leer = Warmweiß, Kaltweiß, Rot, Orange, Grün, Blau, Lila, Farbwechsel), selbst festlegen z. B.
`Warmweiß=w;Rot=#ff0000;Blau=#0000ff;Farbwechsel=fx` – `w` = Weiß-Kanal (`w50` = halb), `fx` = Farbwechsel.
Der **Farbwechsel** läuft im Adapter (auch ohne offene Seite) und bleibt dimmbar; „Sekunden für eine Runde“ = Tempo.

**Ein Tastenpaar am KNX-Taster** reicht. Im ETS das Tastenpaar auf **„Schalten/Dimmen“** stellen (kurz = Schalten,
lang = Dimmen) und zwei eigene Gruppenadressen vergeben (Schalten DPT 1.001, Dimmen DPT 3.007). Beide im KNX-Adapter
anlegen und in der Kachel bei „KNX-Taster: Schalten“ / „Dimmen“ wählen.

| Taster | Wirkung |
| --- | --- |
| oben kurz | Licht aus: einschalten (letzte Farbe) – Licht an: **nächste Farbe** (nach der letzten wieder die erste, Farbwechsel ist eine davon) |
| unten kurz | aus |
| oben lang | heller (vom ausgeschalteten Licht: von dunkel herauf) |
| unten lang | dunkler (bis 1 %, bleibt an) |

Für die Status-LED des Tasters: „Rückmeldung an KNX“ mit einer **eigenen** Gruppenadresse (nicht die Schalt-Adresse).
Kommt ein Dimm-Telegramm in einem unbekannten Format an, steht das im Log.

### Alarmanlage

Kachel **„Alarmanlage“**: zeigt den Zustand (Text aus dem Datenpunkt, z. B. „Unscharf – Ausgangsverzögerung“), wird
bei „scharf“ hervorgehoben und blinkt rot bei **Alarm**. Antippen öffnet die Knöpfe **Unscharf / Scharf** (und
„Intern scharf“, wenn ein Wert dafür eingetragen ist) und zeigt, warum das letzte Scharfschalten scheiterte.

**Alarm quittieren:** Mit „Schalten erlauben“ gibt es im Bedienfenster den Knopf **„Alarm quittieren“** (PIN wird
abgefragt – solange das Bedienfenster offen ist, höchstens 1 Minute, nur einmal: „Unscharf“ und danach „Quittieren“ =
eine PIN; nach dem Schließen wird wieder gefragt). Bei der NOX wird dafür `control.ackAll` automatisch eingetragen (Kachel einmal neu speichern); bei der SPC
gibt es dafür keinen Datenpunkt – dort quittiert das Unscharfschalten.

**Mitteilungen** (Push / Telegram / WhatsApp, wie unter „Allgemein“ eingerichtet): **„Mitteilung bei Alarm“** →
„🚨 ALARM Wohnhaus – Ausgelöst: BWM Garage“ (je Bereich, mit den ausgelösten Meldern) und „Alarm beendet“;
**„auch bei scharf / unscharf“** → „Garage: scharf“, egal ob von SmartView, Bedienteil oder Schlüsselschalter.

Mit dem SPC-Adapter (ab 0.2.0) genauso mit z. B. `spc-edp.0.areas.1` (Unscharf 0, Teilscharf A 1 als „Intern scharf“,
Scharf 3). Mit dem NOX-Adapter reicht das Feld **„Bereich“**, z. B. `nox_alarmzentrale.0.areas.1` – beim Übernehmen werden
Zustand, Befehl (`setState`), Alarm, Fehler und die Werte 1 = unscharf / 5 = scharf eingetragen. Für andere Anlagen
die Datenpunkte und Werte selbst eintragen. Ohne Befehls-Datenpunkt ist die Kachel nur Anzeige.

**Alarmanlage an einem anderen Standort** (über den Adapter **bruecke**): gespiegelte Bereiche wie
`bruecke.0.salon.spc-edp.0.areas.1` stehen in der Auswahl „Bereich“ mit dem Namen des Standorts und werden genauso
ausgefüllt (auch „Melder anzeigen“). Dafür in der Brücke am anderen Standort den ganzen Adapter (z. B. `spc-edp.0`)
freigeben; zum Schalten mit „Schreiben erlaubt“.

**Schalten erlauben** (Haken): Ohne Haken ist die Kachel **nur Anzeige** – keine Knöpfe, und der ioBroker nimmt von
ihr auch keine Befehle an. Mit Haken: Scharf / Unscharf und Melder ab- und einschalten (am besten mit PIN).

**Melder anzeigen** (Haken): Beim Speichern holt SmartView die Melder jedes Bereichs aus dem NOX- bzw. SPC-Adapter
(NOX: braucht die Exportliste). Im Bedienfenster steht jeder Melder mit **offen / zu / abgeschaltet**; mit „Schalten
erlauben“ gibt es **Abschalten / Einschalten** (NOX; die SPC kann das über EDP nicht). Abgeschaltete Melder stehen
zusätzlich oben in der Liste „Abgeschaltet“. Kommen Melder dazu: Kachel einfach nochmal speichern.

**Scharfschaltbereit:** Ist der Bereich unscharf, steht unter dem Zustand „scharfschaltbereit“ (grün) oder „nicht
bereit: MK Küche 1, MK Bad offen“ (orange). Bei Alarm steht da, **welche Melder ausgelöst** haben. Beim Scharfschalten
eines nicht bereiten Bereichs fragt SmartView nach. Dafür braucht der NOX-Adapter ab 0.1.7 die eingefügte
Exportliste (er weiß dann, welcher Melder zu welchem Bereich gehört).

**Mehrere Bereiche in einer Kachel:** Unter „Weitere Bereiche“ beliebig viele anlegen (z. B. Wohnhaus + Garage, je mit
NOX-Bereich). Auf der Kachel wird mit ‹ › umgeschaltet, im Bedienfenster mit Knöpfen – wie bei den Heizkreisen. Ein
Alarm in einem anderen Bereich wird trotzdem angezeigt („ALARM in Garage“). Die PIN gilt für alle Bereiche der Kachel.

### PIN-Schutz (Alarmanlage, Türöffner, …)

Jede schaltende Kachel hat das Feld **„PIN-Schutz“** (4–8 Ziffern). Vor jedem Schalten erscheint ein Ziffernblock;
die PIN wird **vom ioBroker geprüft** (sie steht nur verschlüsselt im Adapter und wird nie an Browser geschickt),
auch für andere Kacheln, die denselben Datenpunkt schalten. Nach 5 falschen PINs ist das Gerät 5 Minuten gesperrt
(Warnung im Log). Die PIN wird **bei jedem Schalten** neu abgefragt, sie wird nirgends gemerkt.
Alarm-Kachel mit **„Scharfschalten ohne PIN“**: Scharf / Intern scharf und Melder wieder **einschalten** gehen ohne PIN
(auch über „Haus verlassen“); **Unscharf**, Melder **abschalten** und **Quittieren** fragen weiter die PIN. Schaltet eine
andere PIN-Kachel ohne diesen Haken denselben Datenpunkt, bleibt die PIN-Abfrage.
Zeitschaltuhr bei PIN-Kacheln: beim **Speichern** wird die PIN abgefragt, zur eingestellten Zeit schaltet der ioBroker dann
ohne Abfrage. Wird die PIN geändert, schalten die alten Zeiten nicht mehr (Warnung im Log), bis die Zeitschaltuhr mit der
neuen PIN nochmal gespeichert wird. Achtung: Apple Home und Alexa (homekit-easy) fragen diese PIN
nicht ab – dort eigene Schutzmöglichkeiten nutzen.

### Tor / Garagentor

- **Getrennte Datenpunkte** für Auf und Zu (optional als Impuls: true, nach 1 s false) oder **ein Datenpunkt**:
  true = auf / false = zu, oder **Taster-Impuls** (jeder Impuls fährt bzw. stoppt).
- **Stopp** optional, **Endlagen** „Position oben“ und „Position unten“ optional → Anzeige offen / geschlossen /
  fährt.
- Ist das Tor schon offen und man drückt Auf, kommt **„… ist schon offen“** und es wird nichts gesendet (ebenso
  „schon zu“). Beim Taster-Impuls mit unbekannter Stellung wird vorher nachgefragt; optional immer nachfragen.

**Zeitschaltuhr (Tor / Tür):** lange drücken bzw. ⏰ im Bedienfenster → Auf oder Zu zu festen Zeiten oder nach Sonnenauf-/-untergang.
Es gelten dieselben Prüfungen wie bei den Knöpfen: schon offen / schon zu → nichts; Impuls-Tor mit unbekannter Stellung → nichts
(der Impuls könnte in die falsche Richtung fahren). **Zu** nur mit dem Haken „Antrieb hat Lichtschranke / Schließkantensicherung“
und nicht, solange die Lichtschranke unterbrochen ist. Bei Art **„Tür mit Motorschloss / Türöffner“** bewegt sich nichts,
dort wird auch ohne diesen Haken zugesperrt (Zeitschaltuhr und „automatisch schließen“); die Kachel zeigt „Versperrt“. Mit PIN: beim Speichern abgefragt. Was nicht ausgeführt wird, steht im Log.

**Automatisch schließen:** „Automatisch schließen nach … Minuten“ – ist das Tor so lange offen, schickt der Adapter
einmal „Zu“ (auch ohne offene Seite). Das geht **nur** mit dem Haken „Der Antrieb hat eine Lichtschranke /
Schließkantensicherung“ und einer Endlage (oben oder unten). Mit dem optionalen **Lichtschranken-Datenpunkt** (true =
unterbrochen) wird gewartet, bis sie frei ist. „Mitteilung beim automatischen Schließen“ meldet es – und warnt, wenn das
Tor 2 Minuten danach noch nicht zu ist.

### Heizung / Raumregler

Nur der Sollwert ist Pflicht, alles andere kommt dazu, wenn es eingetragen ist:

- **Betriebsart**: Knöpfe zum Umschalten, der aktive ist blau (aus der Rückmeldung). Standard sind die
  KNX-HVAC-Modi `1=Komfort;2=Standby;3=Nacht;4=Frostschutz`; hat der Datenpunkt eigene Texte, werden
  diese verwendet. Eigene Liste im Feld „Betriebsarten“, z. B. `0=Aus;1=Heizen;2=Kühlen`.
- **Rückmeldung Sollwert**: angezeigt wird der Wert, den der Regler meldet (nach einem Tastendruck
  kurz der gesendete Wert).
- **Heizt gerade / Stellgröße**: Ein/Aus oder Ventilstellung in % – die Kachel leuchtet, solange geheizt wird.
- Raumtemperatur, Luftfeuchte und „Fenster offen“ stehen klein auf der Kachel und groß im Bedienfeld.
- **Sollwert min./max.**: Grenzen für − / + (leer = vom Datenpunkt).

### Heizkreise in einer Kachel

Die Kachel **„Heizung / Raumregler“** ist ein Raumregler (Einzelraumregelung) – oder mehrere: Unter **„Weitere
Heizkreise / Räume“** lassen sich beliebig viele Kreise anlegen (z. B. Fußbodenheizung, Heizkörper, Warmwasser), jeder
mit eigenem Sollwert, Ist-Temperatur, Betriebsart, Heizt/Ventil und Fenster. Die Felder oben in der Kachel sind
Kreis 1 (Name unter „Name dieses Kreises“). Auf der Kachel wird mit **‹ ›** umgeschaltet, im Bedienfenster mit Knöpfen;
− / + und die Betriebsart wirken immer auf den gewählten Kreis. Jedes Gerät merkt sich den zuletzt gewählten Kreis.
**Betriebsarten pro Kreis:** Jeder Kreis hat sein eigenes Feld „Betriebsarten“ (z. B. Fußbodenheizung `0=Standby;1=Automatik;4=Normal`,
Heizkörper `0=Standby;1=Automatik;2=Normal`). Die Tasten kommen nur aus diesen Texten bzw. aus dem Datenpunkt „Betriebsart
umschalten“ – nie aus der Rückmeldung/dem Status. Der Status wird unten als „Status“ mit seinen eigenen Texten angezeigt.

### Zeitschaltuhr

Bei **Schaltern, Dimmern und Rollläden**: **lange auf die Kachel drücken** (auch in Listen und auf dem
Grundriss) → **⏰ Zeitschaltuhr**. Beliebig viele Schaltzeiten, je mit

- **Wochentagen** (einzeln antippen oder schnell „täglich“, „Mo–Fr“, „Sa–So“),
- **Uhrzeit** oder **Sonnenaufgang / Sonnenuntergang** mit Verschiebung in Minuten (−30 = 30 min vorher),
- **Aktion**: Ein / Aus, Dimmer auf %, Rollladen Auf / Ab / Position.
- **wenn es dunkel / hell wird** – nach dem **Helligkeitssensor** (Helligkeit in lx oder Ein/Aus-Dämmerungswert, z. B. Wetterstation; ✎ → Einstellungen: Datenpunkt, „Dunkel
  unter“ / „Hell über“ in lx und „Erst schalten nach“ Minuten, damit Wolken oder Scheinwerfer nichts auslösen; höchstens einmal
  am Tag). Ohne Sensor wie Sonnenunter- / -aufgang,
- **Häkchen** bei Uhrzeit-/Sonnen-Schaltzeiten: **nur wenn es dunkel ist** (z. B. 06:00 Ein nur, solange es noch dunkel ist)
  oder **nur wenn es hell ist** (z. B. 07:30 Aus nur, wenn es schon hell ist) – eines schließt das andere aus (ausgegraut),
- **nur im Zeitraum** für die ganze Zeitschaltuhr (TT.MM bis TT.MM, auch über Neujahr, jedes Jahr wieder).

**Beispiel Weihnachtsbeleuchtung:** Zeitraum 01.12 bis 06.01 · „wenn es dunkel wird“ → Ein · 22:30 → Aus · 06:00 → Ein (nur wenn
es dunkel ist) · „wenn es hell wird“ → Aus. Händisch schalten geht jederzeit über die Kachel.

Geschaltet wird **vom ioBroker** – auch wenn kein Gerät offen ist. Kacheln mit aktiver Zeitschaltuhr
zeigen ⏰. Für Sonnenauf-/-untergang braucht ioBroker den Standort (Einstellungen → System → Breiten-
und Längengrad). Verpasste Zeiten (z. B. während eines Neustarts) werden nicht nachgeholt; eine
Schaltzeit, die bis zu 5 Minuten zu spät erkannt wird, schaltet noch. Die Zeitschaltuhren liegen in
`timers.json` im Datenverzeichnis und lassen sich auch einstellen, wenn „Bearbeiten“ gesperrt ist.

### Liste

Seite der Art **Liste**: eine Zeile pro Eintrag – Licht mit **EIN / AUS** und Statuslampe, Dimmer mit
**− / +** und Balken, Rollladen mit **▲ ▼ STOPP**, Heizung mit − Sollwert +, Werte rechts. Gut bei
vielen Lichtern am Touch-PC. Kacheln und Liste lassen sich jederzeit umschalten (Seite bearbeiten).

### Optionale Darstellung (wie beim Gira-HomeServer)

Unter ⚙ **Allgemein & Mitteilungen → Darstellung** – alles standardmäßig aus:

- **Datum in der Kopfzeile** (Touch-PC).
- **Beschriftung über den Kacheln** – der Name steht über der Kachel statt darin. Im Kachel-Dialog kann man das pro
  Kachel anders einstellen („Beschriftung: über der Kachel / in der Kachel“).
- **Werte in der Kopfzeile** neben der Uhr (Touch-PC), z. B. mehrere Außentemperaturen und Außenfeuchten: unter
  ⚙ Allgemein mit „+ Wert“ – Name (z. B. „Nord“), Datenpunkt, optional Einheit und Nachkommastellen.
- **Seitenleiste ausblenden** – Navigation wie ein Menü: die erste Seite bekommt „Seite öffnen“-Kacheln
  für die Bereiche, oben erscheint **zurück**.
- **Geteilter Bildschirm am Touch-PC** – rechts oben und rechts unten feste Bereiche mit Reitern,
  z. B. oben Kameras | Photovoltaik, unten Wetterstation. Am Handy bleiben das normale Seiten.

### Grundriss

**Lagepläne als Kachel:** Kachel-Art „Grundriss / Lageplan“ zeigt eine Grundriss-Seite samt Symbolen (bedienbar)
auf einer normalen Kachel-Seite – so passen mehrere Lagepläne auf eine Seite, jeder in eigener Größe und frei
platzierbar. Antippen neben die Symbole öffnet den Plan groß. Die Grundriss-Seiten selbst kann man in den
Seiten-Einstellungen „In der Seitenleiste ausblenden“; bearbeitet werden sie weiter dort (Symbole setzen/ziehen).

Symbolgröße pro Grundriss-Seite (✎ → Seite bearbeiten → „Symbolgröße auf dem Grundriss“: sehr klein, klein,
normal, groß) – für Lagepläne mit vielen Symbolen. Jedes Symbol lässt sich im Kachel-Dialog unter
„Symbol drehen“ in 45°-Schritten drehen (z. B. Wandlampe zur Wand).

Seite der Art **Grundriss** anlegen → **Bild wählen** (PNG, JPG, SVG, WebP, GIF oder **PDF**, bis
20 MB). Eine PDF (z. B. der Plan vom Architekten) wird im Browser in ein Bild umgewandelt: bei
mehreren Seiten wird nachgefragt, welche, weiße Ränder werden abgeschnitten. Danach **auf den
Plan tippen**, wo ein Taster, Licht, Kontakt, Rollladen oder eine Kamera sitzt → Art und Datenpunkt wählen. Symbole lassen sich ziehen. In der Ansicht schaltet ein
Antippen Schalter und Tasten direkt; Dimmer, Rollläden, Heizung und Werte öffnen ein Bedienfeld,
Kameras das Vollbild. Leuchtende Symbole = ein, rot = Alarm. Mit **− / +** zoomen (am Handy).

### Haushaltsgeräte (Aus / Läuft / Fertig)

Eine Kachel für mehrere Geräte – Waschmaschine, Trockner, Geschirrspüler … –, je Gerät eine Zeile mit **Aus**,
**Läuft** (mit „noch 0:43 h“, wenn es eine Restzeit gibt) oder **Fertig** (orange). Die Datenpunkte dürfen aus
verschiedenen Adaptern kommen.

**Gerät auswählen:** Im Kachel-Dialog gibt es pro Gerät die Auswahl **„Gerät auswählen“** – SmartView sucht selbst:
**Home Connect** (Bosch, Siemens, Neff, Gaggenau), **Samsung SmartThings** (Waschmaschine, Trockner, Geschirrspüler mit
Restzeit), **Steckdosen mit Strommessung** (Shelly, Tasmota) und bei **allen anderen Marken / Adaptern** (Miele, AEG /
Electrolux, LG …) Datenpunkte, deren Name nach Waschmaschine, Trockner, Geschirrspüler, Backofen … aussieht und die ein
Status oder eine Leistung sind („erkannt“). Die Auswahl füllt Name, Symbol, Erkennung, Datenpunkt und Restzeit aus. Bei
„erkannt“ die Texte für **Läuft / Fertig** einmal prüfen (welchen Wert das Gerät während des Programms und danach zeigt).

| Erkennung | Datenpunkt | Wann |
| --- | --- | --- |
| **Leistung** (z. B. Shelly Plug) | Leistung in W (kW wird erkannt) | läuft ab „Läuft ab (W)“ (Standard 10 W) für mindestens 1 Minute – kurze Knitterschutz-Drehungen zählen nicht; **fertig**, wenn die Leistung so viele Minuten darunter bleibt (Standard 3, Trockner eher 5) |
| **Status** (z. B. Home Connect) | z. B. `homeconnect.0.<Gerät>.status.BSH_Common_Status_OperationState` | läuft bei *Run / DelayedStart / Pause*, fertig bei *Finished*; Tür geöffnet (*Ready*) = wieder Aus; abgebrochen = keine Mitteilung. Eigene Werte mit `;` trennbar |

- **Mitteilung, wenn fertig** (Haken): „Trockner ist fertig – Lief 1 h 35 min“ als Push / Telegram / WhatsApp – wie
  in den Einstellungen eingerichtet. Mehrere Geräte überschreiben sich am Handy nicht.
- **Fertig** bleibt stehen, bis man auf die Zeile **tippt** (= gesehen, auf allen Geräten) oder das Gerät wieder
  startet – oder nach „„Fertig“ verschwindet nach (Stunden)“. Ein Neustart des Adapters vergisst es nicht.
- **Nur laufende / fertige anzeigen** spart Platz.
- Restzeit (optional): z. B. Home Connect `…RemainingProgramTime` (Sekunden; Einheit „min“ wird erkannt).

### Fensterübersicht für alles (z. B. „alle Lichter sind aus“)

Die Fensterübersicht geht auch für andere Dinge, die an/aus sind: im Kachel-Dialog eigene **Wörter** für
offen / gekippt / geschlossen (z. B. „an“ / „aus“) und für **„wenn nichts offen ist“** (z. B. „alle Lichter sind
aus“), ein **Symbol je Zustand** (z. B. Glühbirne) und **„Farbe, wenn offen“: gelb wie eingeschaltet** statt rot.
Zusammen mit **„Nur offene anzeigen“** stehen dann nur die eingeschalteten Lichter mit ihrem Symbol da – sind alle aus,
nur die Überschrift „alle Lichter sind aus“. Auch die Mitteilungen nehmen die eigenen Wörter.

### Fensterübersicht: Magnetkontakte auswerten

Pro Fenster bis zu zwei Kontakte (true = offen, jeder einzeln „umgekehrt“) und die **Auswertung** passend zur
Verdrahtung:

| Auswertung | zu | gekippt | offen |
|---|---|---|---|
| Kontakt 1 = offen, Kontakt 2 = gekippt (Standard) | beide zu | Kontakt 2 offen | nur Kontakt 1 offen |
| ein Kontakt offen = gekippt, beide offen = offen | beide zu | einer offen | beide offen |
| eigene Tabelle | für jede der 4 Kombinationen frei wählbar | | |

Ein neues Fenster übernimmt die Einstellungen des vorigen (meist sind alle gleich verdrahtet).

Optionen der Fenster-Kachel (alle freiwillig, ohne sie bleibt alles wie bisher):

- **Bereich** pro Fenster: Fenster mit gleichem Bereich (z. B. „Küche“) stehen als **eine Zeile** da – alle zu =
  „Küche geschlossen“, sonst „Küche“ mit „links offen · Tür gekippt“ darunter und seit wann.
- **Nur offene / gekippte anzeigen**: Sind alle zu, steht nur die Überschrift mit „alle geschlossen“ da; geht etwas
  auf, erscheint es (offene zuerst).
- **Hervorheben, wenn länger offen als … Minuten**: Das Fenster wird rot mit ⚠ markiert.
- **Warnen, wenn** (Datenpunkt, z. B. Regen, Alarmanlage scharf, Heizung an) + **Warntext**: Ist er true und etwas
  offen oder gekippt, erscheint der Warntext rot in der Überschrift und die offenen Fenster sind rot umrandet.
- **Mitteilung senden**: schickt eine Nachricht (App-Push, Telegram, WhatsApp – was eingerichtet ist), wenn ein Fenster
  bzw. Bereich länger als die eingestellten Minuten offen ist (einmal pro Öffnen) und wenn „Warnen, wenn“ eintritt,
  während etwas offen ist („Fenster: Regen! – Offen: Küche (links offen)“). Was beim Start des Adapters schon offen
  ist, wird nicht nochmal gemeldet.

### KI-Erkennung im Kamerabild (livecam 0.5.1 oder neuer)

Ist bei der Kamera im livecam-Adapter die **KI-Erkennung** eingeschaltet, kann die Kamera-Kachel sie anzeigen:

- **„KI-Erkennung anzeigen“** ankreuzen: Personen (rot), Fahrzeuge (gelb) und Tiere (grün) bekommen im Livebild einen
  Rahmen mit Beschriftung, oben rechts steht die Anzahl (🧍 1 🚗 2). Auch im Vollbild.
- **„Erkennungen in die Meldungen“:** *nur in die Liste* = jede neue Erkennung landet mit Foto in der Liste
  „Meldungen“ (⚙ → Meldungen, Foto antippen = groß); *in die Liste und als Mitteilung* = zusätzlich Push/Telegram
  (mit Foto)/WhatsApp, je nach „Senden über“. Dieselbe Art (z. B. Person) bei derselben Kamera höchstens einmal pro
  Minute.
- **„Erkennungen melden“:** *immer*, *nur wenn die Alarmanlage scharf ist* oder *wenn scharf oder intern scharf*.
  Darunter die Alarm-Kachel wählen, deren Zustand gilt (bei mehreren Bereichen reicht einer). Die Rahmen im Bild
  sieht man trotzdem immer.

### Lageplan: Ebenen und Kameras

- **Ebenen (Gewerke):** Oben am Lageplan (und klein in der Lageplan-Kachel) gibt es Knöpfe für Licht, Beschattung,
  Heizung/Klima, Fenster/Türen, Sicherheit, Brand, Kamera, Energie und Sonstiges – nur für die Ebenen, die im Plan
  vorkommen. Antippen blendet die Symbole dieser Ebene aus bzw. wieder ein (gemerkt pro Gerät).
  **Symbole mit Alarm** (z. B. Rauchmelder, offenes Fenster mit „rot hervorheben“) **bleiben immer sichtbar.**
- Die Ebene ergibt sich automatisch aus Art und Symbol der Kachel (Lampe → Licht, Rollladen → Beschattung, Flamme →
  Brand …); im Kachel-Dialog lässt sie sich unter **„Ebene im Lageplan“** ändern.
- **Kameras im Lageplan:** Kachel-Art „Kamera“ auf den Plan setzen. Mit der Maus darüberfahren zeigt ein kleines
  Livebild, ein Klick öffnet die Kamera groß (am Handy/Touch: antippen = groß).

### Klingel und Sprechstelle

Unter ⚙ **Allgemein & Mitteilungen → Klingel**:

- **Sprechstelle (livecam-Adapter)** wählen, z. B. `livecam.0` – dann kann SmartView alles wie die
  Kamerawand: **Klingelton** (Melodie und Lautstärke wie in livecam unter `/tones` gewählt),
  **Abheben und Sprechen**, **Ablehnen / Auflegen**, **Tür öffnen**, rotes **🔔 n** oben bei verpassten
  Anrufen und die **Anrufliste mit Fotos** (auch im Menü ⚙). Läutet es, erscheint die Kamera der
  läutenden Station groß; abgehoben wird an dem Gerät, an dem man zuerst „Abheben“ tippt.
  Während des Gesprächs gibt es zwei Schieberegler: **🔊 Lautstärke** und **🎤 Mikrofon** (0–300 %, jedes Gerät
  merkt sich seine Einstellung).
  **Von innen anrufen:** im Menü ⚙ **„📞 Haustür anrufen“** (eine Zeile je Sprechstelle mit IP) – zum Sprechen mit
  jemandem draußen oder um Lautstärke und Mikrofon einzustellen. Braucht livecam 0.4.0; die Sprechstelle muss
  eingehende Anrufe automatisch annehmen (siehe livecam-Anleitung).
- Ohne Sprechstelle: Datenpunkt „läutet“, Kamera und optional „Tür öffnen“ – dann zeigt SmartView beim
  Läuten nur das Kamerabild mit „Tür öffnen“.

Im Menü ⚙ lässt sich pro Gerät der **Klingelton ein/aus** schalten und **testen**.

**Mikrofon zum Sprechen:** Browser geben das Mikrofon nur auf sicheren Seiten frei – also SmartView
über **https** (Zertifikat installiert) öffnen, oder am Touch-PC die http-Adresse in Edge unter
`edge://flags/#unsafely-treat-insecure-origin-as-secure` eintragen (wie bei der Kamerawand, nur mit
Port 8098). In VIS-2 als iframe: `allow="microphone; autoplay"`. Der Ton muss einmal durch Antippen
der Seite freigegeben werden (Browser-Regel); im Kiosk-Betrieb hilft
`--autoplay-policy=no-user-gesture-required` in der Edge-Verknüpfung.

### Zugriff von unterwegs (ohne VPN-App)

SmartView von überall öffnen, **ohne VPN-App und ohne offenen Port am Router** – über **Tailscale Funnel** (kostenlos) oder
einen **eigenen Server** mit dem Relay-Programm der VMS (`tools/remote/alvms-relay.py`). Von außen nur mit Benutzer, Passwort und
Authenticator-Code (dazu 10 Wiederherstellungs-Codes); Zwei-Faktor und Fernzugang lassen sich nur im Heimnetz ändern. Status,
Adresse mit QR-Code und die Zeile für den Server: Menü → Fernzugang. Anleitung: `tools/remote/FERNZUGANG.md`. Zum **Sprechen** mit
der Sprechanlage von unterwegs zusätzlich einen TURN-Server in livecam (0.10.0+) eintragen – steht ebenfalls dort.
Läuft SmartView selbst mit HTTPS auf Port 443 und Tailscale Funnel ebenfalls auf 443, öffnet SmartView den Port nur auf den
LAN-Adressen (Warnung im Log) – Tailscale behält seine eigene Adresse.

### Nicht stören (kein Klingelton)

- **⚙ → „Nicht stören (kein Klingelton)“** schaltet den Klingelton auf **allen** Geräten aus; beim Läuten erscheint das
  Bild trotzdem. Oben steht dann 🔕. Dasselbe über den Datenpunkt **`smartview.0.ring.dnd`** (z. B. als Schalter-Kachel,
  aus logik oder per Alexa über homekit-easy); `smartview.0.ring.dndActive` zeigt, ob es gerade gilt.
- **Automatisch:** unter ⚙ Allgemein → Klingel „Nicht stören automatisch von … bis …“, z. B. 22:00 bis 07:00 (auch über
  Mitternacht).
- Optional „auch keine Klingel-Mitteilungen“ über Telegram / WhatsApp, solange „Nicht stören“ gilt.
- Der Schalter „Klingelton an diesem Gerät“ bleibt zusätzlich – für ein einzelnes Gerät dauerhaft.

### Energiefluss (PV)

Mit dem Adapter **energie** (`iobroker url https://github.com/andreaslampl/ioBroker.energie`) gibt es die
Kachel-Art **„Energiefluss“**: animierter Fluss PV → Haus, Netz, Batterie und Verbraucher. Anzeige wählbar:
nur Fluss, Fluss mit Tageswerten, nur Tageswerte (Erzeugt, Verbraucht, Bezug, Einspeisung, Autarkie,
Eigenverbrauch) oder nur Tageskurve – für einzeln verschiebbare Teile einfach mehrere Kacheln anlegen.
Antippen öffnet die große Ansicht mit Tageskurve (‹ › blättert durch die letzten Tage). Datenpunkte,
Modbus-Faktoren, die Darstellung (rund/eckig, Linien, Animation, Symbole) und die Anordnung der Symbole
(„Anordnen“ auf der Seite /flow des Adapters) stellt man im Adapter energie ein, nicht in SmartView. Größe „groß“ = volle Breite.

Ist im Adapter energie (ab 0.10.0) der Reiter **Jahresabrechnung** eingeschaltet, zeigt die große Ansicht unten,
ob der Stromverbrauch im Plan der Jahresabrechnung liegt (% über / unter Plan, bisher / erwartet, Hochrechnung,
Nachzahlung oder Guthaben). Als eigene Kachel: Anzeige „nur Jahresabrechnung“.

### Verlauf / Diagramm

Kachel **„Verlauf / Diagramm“**: Werte über die Zeit als Kurve, z. B. Außen- und Innentemperatur, PV-Leistung oder
wann das Gartenlicht an war (Ein/Aus-Werte als Balken). Bis zu 8 Datenpunkte; gleiche Einheit = gemeinsame Kurve,
andere Einheiten bekommen ein eigenes Diagramm darunter. Auf der Kachel 6 Stunden bis 1 Jahr (wählbar), antippen
öffnet die große Ansicht mit **6 h / 24 h / 7 Tage / 30 Tage / 1 Jahr** und **‹ ›** zum Blättern; mit der Maus
oder dem Finger über die Kurve fahren zeigt die Werte zu jedem Zeitpunkt.

Die Werte kommen aus einem **Verlaufs-Adapter** (history, sql oder influxdb – einer muss installiert sein; ohne
Auswahl der Standard aus den ioBroker-Systemeinstellungen). Mit dem Haken **„Aufzeichnung einschalten“** schaltet
SmartView beim Übernehmen die Aufzeichnung für die gewählten Datenpunkte ein – Werte gibt es erst ab dann.

Auch **Anzeige-Kacheln** (Wert, mehrere Werte) zeigen im Bedienfenster den **Verlauf**, sobald ihr Datenpunkt
aufgezeichnet wird.

### Wallbox

Kachel-Art **„Wallbox“**: Ladeleistung, Zustand (Kein Auto / angesteckt / Lädt / Fehler), in diesem Ladevorgang
geladene kWh und der Lademodus des PV-Überschussladens. Bei der **Siemens VersiCharge** genügt es, die
Wallbox-Instanz (Adapter [versicharge](https://github.com/andreaslampl/ioBroker.versicharge)) und die
Energie-Instanz zu wählen – die Datenpunkte füllt SmartView beim Speichern selbst aus. Andere Wallboxen: die
Datenpunkte selbst wählen.

Antippen öffnet das Bedienfenster mit den Modi **PV / Min+PV / Schnell / Aus / Manuell** (Regelung im Adapter
energie, Reiter „Wallbox“). Im Modus „Manuell“ lässt sich der Ladestrom mit − / + einstellen. Auf einer großen
Kachel (Größe „groß“ oder 2 Zeilen hoch) liegen die Modus-Tasten direkt auf der Kachel.

Schränkt energie das Laden ein (Wärmepumpe läuft, Bezugsgrenze), steht der Grund **orange** auf der Kachel, z. B.
„Pause – Wärmepumpe läuft“ oder „6 A – Wärmepumpe läuft“.

### Webradio (Sonos)

Kachel **„Webradio“** für den Adapter [sonos-radio](https://github.com/andreaslampl/ioBroker.sonos-radio) – damit
muss die Radio-Seite nicht extra geöffnet werden. Am einfachsten im Feld **„Webradio-Instanz“** die Instanz wählen
(z. B. `sonos-radio.0`, bei einer neuen Kachel schon vorausgewählt): beim Übernehmen kommen **alle Räume** (Sonos und WiiM)
von selbst in die Kachel, umgeschaltet wird mit ‹ ›. Neue oder umbenannte Räume: Kachel nochmal übernehmen.
Wer nur einzelne Räume will: Instanz auf „keine“ stellen und den **Sender-Datenpunkt des Raums** wählen
(`sonos-radio.0.rooms.<Raum>.station`); Spielt, Lautstärke, Titel, Gruppe und Erreichbar ergänzt SmartView beim
Übernehmen selbst.

- Kachel: laufender Sender (oder „Aus“), Titel, Lautstärke.
- Antippen: ein Knopf pro Sender (die Senderliste aus den Einstellungen von sonos-radio), **Stopp**, Lautstärke − / +
  in 2er-Schritten, Titel und mit welchen Räumen gerade zusammen gespielt wird.
- **Weitere Räume**: wie bei den Heizkreisen – pro Raum Name + Sender-Datenpunkt, auf der Kachel ‹ › zum Umschalten,
  im Bedienfenster Knöpfe. Welcher Raum gewählt ist, merkt sich jedes Gerät selbst.

Gruppen (mehrere Räume gleichzeitig) stellt man weiter auf der Radio-Seite von sonos-radio zusammen (Link-Kachel).

**Favoriten & Playlists** (sonos-radio 0.5.0+): Das Fenster der Kachel zeigt zusätzlich die **„Meine Sonos“-Favoriten und
Sonos-Playlists** (bei WiiM die **Voreinstellungen der WiiM-App**) als Knöpfe und **⏮ / Pause / ⏭**. Bei schon vorhandenen
Radio-Kacheln einmal ✎ → Kachel öffnen → Speichern, damit SmartView die neuen Datenpunkte übernimmt.

### Fensterkontakt im Lageplan

Kachel **„Fensterkontakt / Magnetkontakt“**: ein Fenster oder eine Tür als Symbol, **rot** wenn offen, **orange** wenn
gekippt. Ausgewertet wird wie in der Fensterübersicht (zweiter Kontakt, „ein Kontakt offen = gekippt, beide = offen“,
eigene Tabelle, umgekehrt). Mit **„Wenn zu, ausblenden“** ist das Symbol nur da, solange etwas offen ist – im
Bearbeiten-Modus bleibt es sichtbar, damit man es verschieben kann.

### Luftentfeuchter / Klimagerät

Kachel **„Luftentfeuchter / Klimagerät“**: Ein/Aus, Sollwert mit − / + (Luftentfeuchter in %, Schritt 5; Klimagerät
in °C, Schritt 0,5), Betriebsart und Lüfterstufe als Knöpfe (Texte aus dem Datenpunkt oder selbst, z. B.
`1=Leise;2=Mittel;3=Stark`), Ist-Feuchte / -Temperatur und **Störung / Wassertank voll** (Kachel rot). Lange drücken
= Zeitschaltuhr (Ein/Aus).

- **Räume:** beliebig viele Räume mit Luftfeuchte und Temperatur. Im Bedienfenster stehen alle einzeln und der
  Mittelwert, auf der Kachel der Mittelwert („Ø 64 %“).
- **Automatik nach Luftfeuchte:** Haken setzen, „Ein ab“ (z. B. 65 %) und „Aus bei“ (z. B. 55 %) eintragen. Erreicht
  der Mittelwert der Räume 65 %, schaltet SmartView ein; fällt er auf 55 %, wieder aus. Das läuft im Adapter, auch wenn
  keine Seite offen ist. Geschaltet wird nur beim Überschreiten der Grenzen – wer dazwischen von Hand ein- oder
  ausschaltet, wird nicht überstimmt. Ohne Räume zählt die Luftfeuchte der Kachel selbst.

### Lüftung (Stufen über Kontakte, z. B. Wernig)

Kachel **„Lüftung“** für Wohnraumlüftungen, die ihre Stufen über geschaltete Kontakte bekommen.

- **Kontakte:** der Reihe nach eintragen (Kontakt 1, 2, 3 …, z. B. Schaltaktor-Kanäle). Standard: Stufe 1 = Kontakt 1,
  Stufe 2 = Kontakte 1+2, Stufe 3 = Kontakte 1+2+3 (so braucht es z. B. die Wernig). Andere Lüftungen: unter
  „Stufen → Kontakte“ selbst festlegen, z. B. `1;2;3` (jede Stufe ein eigener Kontakt) – Stufen mit `;` trennen, Kontakte
  einer Stufe mit Komma. Namen der Stufen optional, z. B. `Feuchteschutz;Normal;Intensiv`.
- **Sperre fürs Heizregister:** die Lüftung läuft nur, wenn die Außentemperatur mindestens „Läuft ab“ hat (Standard 5 °C)
  **oder** die Heizungspumpe läuft. Sonst schaltet SmartView alle Kontakte aus und zeigt „Gesperrt: …“; die gewählte
  Stufe bleibt gemerkt und kommt wieder, sobald es erlaubt ist. Fehlt der Wert eines eingestellten Fühlers, bleibt sie
  aus (sichere Seite). Wieder frei erst 0,5 °C über der Grenze.
- **Automatik (optional):** Luftqualitäts-Fühler wählen (CO₂, VOC oder Luftfeuchte) und z. B. `800=2;1200=3` eintragen:
  ab 800 Stufe 2, ab 1200 Stufe 3, darunter Stufe 1. Zurück erst 50 unter der Schwelle, höchstens alle 2 Minuten ein
  Wechsel. Ohne Fühler gibt es den Knopf „Automatik“ nicht.
- **Stoßlüften:** höchste Stufe (oder „Stoßlüften mit Stufe“) für 30 Minuten (einstellbar), danach wie vorher.
- **Zeitschaltuhr** (lange drücken oder ⏰ im Bedienfenster): Stufe, Aus, Automatik, Stoßlüften.
- Alles läuft im Adapter, auch ohne offene Seite. Die Kontakte schaltet nur SmartView (nicht direkt von der Seite),
  damit die Sperre immer gilt; beim Umschalten erst aus, dann ein. Schaltet jemand über KNX auf eine gültige Stufe,
  übernimmt SmartView sie (nach 3 Sekunden, nicht kurz nach einer Sperre wie beim Abtauen); ein Muster, das zu keiner
  Stufe passt, wird korrigiert. Mit „Schalten von außen nicht übernehmen“ stellt SmartView immer seine eigene Stufe wieder
  her (z. B. wenn eine alte KNX-Logik die Kontakte auch schaltet). PIN ist möglich.

### Brandmeldeanlage (FC20)

Kachel **„Brandmeldeanlage (FC20 / Cerberus PRO)“** für den Adapter
[fc20-cerberus-bacnet](https://github.com/andreaslampl/ioBroker.fc20-cerberus-bacnet): FC20-Instanz wählen, die
Datenpunkte füllen sich selbst. **„Mitteilung bei Brandalarm und Voralarm“** schickt „🔥 BRANDALARM“ bzw.
„⚠️ Voralarm“ mit den Meldern, **„auch bei Störung“** zusätzlich Störungen.

- **Kachel:** ALARM (rot, mit den Meldern) / Voralarm / Störung (orange, mit Text) / Abschaltung aktiv / keine
  Verbindung / Ruhe.
- **Bedienfenster:** Alarm-, Störungs- und Abschaltungs-Listen, letzte Meldung der Zentrale, Verbindung.
- **Melder anzeigen:** beim Speichern werden die Melder der Zentrale geholt (Ordner „Melder“) – jeder mit Zustand.
- **Schalten erlauben** (sonst nur Anzeige, auch der ioBroker nimmt dann nichts an): **Akustik ab**, **Rücksetzen**
  (mit Nachfrage) und **Melder abschalten / einschalten** (über die Betriebsart, mit Nachfrage beim Abschalten).
  Dafür muss im FC20-Adapter „Befehle erlauben“ gesetzt sein. Eine **PIN** ist dringend empfohlen.

**Einzelne Melder im Lageplan:** Kachel **„Brandmelder / Sounder einzeln“** – Melder oder Sounder aus der Liste des
FC20-Adapters wählen, beim Speichern füllen sich die Datenpunkte und die Beschriftung selbst. Das Symbol kommt aus der
Zentrale (**Rauchmelder**, **Wärmemelder**, **Handmelder**, **Sounder**) oder wird im Dialog gewählt. Auf dem Plan:
**Alarm** rot und pulsierend (bleibt sichtbar, auch wenn die Ebene „Brand“ ausgeblendet ist), **Voralarm** orange,
**Störung** gelb, **abgeschaltet** grau durchgestrichen. Antippen zeigt den Zustand, mit **„Abschalten / Einschalten
erlauben“** auch diese Knöpfe (PIN empfohlen). Auf Grundriss-Seiten im Bearbeiten-Modus legt **„🔥 Alle Brandmelder
hinzufügen“** für jeden Melder und Sounder, der noch nicht auf dem Plan ist, ein Symbol oben links an – dann an den
richtigen Platz ziehen und speichern.

### Haus verlassen

Kachel **„Haus verlassen (alles aus mit einem Knopf)“**. Sie braucht keine eigenen Datenpunkte, sondern nimmt die
Kacheln, die es schon gibt:

- **Alle Lichter aus:** Schalter und Dimmer auf der Ebene „Licht“ (Glühbirne, Lampe, Wand-/Deckenlampe … oder Ebene
  im Kachel-Dialog). Steckdosen und andere Schalter bleiben an.
- **Rollläden zu, Markisen ein** (gesperrte Rollläden – Wind/Regen – werden ausgelassen und angezeigt).
- **Heizung auf Betriebsart:** z. B. `2` (KNX Standby) für alle Heizungs-Kacheln mit Betriebsart, auch alle Kreise.
- **Alarmanlage scharf:** die gewählte Alarm-Kachel (die braucht „Schalten erlauben“) – **„Diese Bereiche“**: nur die
  angehakten Bereiche, nichts angehakt = alle. Hat sie eine PIN, wird sie **einmal** abgefragt. Nicht
  scharfschaltbereite Bereiche werden vorher angezeigt.
- **Radio aus**, **Luftentfeuchter / Klimageräte aus**.

- **Lichter aus / Rollläden aus:** „Kacheln der Seite und zusätzliche Datenpunkte“ (Standard) oder „nur die
  zusätzlichen Datenpunkte“.
- **Nur diese Lichter / Nur diese Rollläden:** Häkchen-Liste der Kacheln – nichts angehakt = alle wie oben.
- **Zusätzliche Datenpunkte aus dem ioBroker:** auch Geräte ohne Kachel – Name, Datenpunkt, Gruppe und Wert.
  „Licht“ gehört zum Haken „Lichter aus“ (Wert leer = `false`), „Rollladen“ zum Rollladen-Haken (mit der
  Verzögerung; Wert leer = `true`, KNX 1 = ab), „Sonstiges“ wird immer geschrieben (z. B. `0_userdata.0.Anwesend` =
  `false`). Beim „Ankommen“ genauso (Licht leer = `true`, Rollladen leer = `false` = auf). Diese Datenpunkte darf nur
  der Knopf schreiben, nicht die Seite selbst.

Antippen öffnet erst eine Übersicht: was geschaltet wird (mit Anzahl) und welche **Fenster noch offen** sind. Erst der
Knopf „Haus verlassen“ darin schaltet. Was schon aus ist, bekommt keinen Befehl. Geschaltet wird im Adapter – die Seite
darf danach zugehen.

- **Rollläden (und Alarmanlage) erst nach … Minuten:** Zeit zum Hinausgehen; Lichter, Heizung, Radio gehen sofort.
- **Alarmanlage scharf nach … Minuten:** eigene Zeit nur für die Alarmanlage (leer = mit den Rollläden, 0 = sofort).
- **Mitteilung, ob die Alarmanlage scharf ist:** 90 s nach dem Scharfschalten „Alarmanlage scharf ✓“ oder „Alarmanlage
  NICHT scharf“ mit den Bereichen.
- **Mitteilung senden:** was geschaltet wurde (Push / Telegram / WhatsApp, wie unter „Allgemein“ eingerichtet) – und
  eine Warnung „Alarmanlage NICHT scharf“, wenn sie 90 s nach dem Befehl nicht scharf ist (steht auch im Log).
- **Auch von ioBroker / Alexa / Apple Home auslösbar:** legt `smartview.0.scenes.<Seite>_<Kachel>` an (Taste,
  `true` = auslösen) – z. B. als Schalter in homekit-easy (dann auch für Alexa), aus logik oder einem Skript.
  **Achtung:** dort wird **keine PIN** abgefragt. Scharf schalten geht so; **unscharf** schaltet „Ankommen“ über den
  Datenpunkt nur mit dem eigenen Haken „Alarm auch über den Datenpunkt unscharf schalten (ohne PIN!)“ – sonst schaltet
  es alles andere, die Alarmanlage bleibt scharf (Hinweis in der Mitteilung).

### Ankommen

Kachel **„Ankommen (Alarm aus, Heizung, Licht)“** – das Gegenstück: Alarmanlage **unscharf** (die angehakten bzw.
alle Bereiche der gewählten Alarm-Kachel, PIN einmal; über den Datenpunkt nur mit Extra-Haken, siehe oben), Heizung auf eine Betriebsart (z. B. `1` = Komfort), **gewählte Lichter an** – mit
„nur wenn dunkel“ nach Sonnenauf-/-untergang (Standort aus den ioBroker-Systemeinstellungen; ohne Standort gehen sie
immer an), **Rollläden auf** (Markisen bleiben ein). Ein noch wartendes „Haus verlassen“ (Verzögerung) wird
abgebrochen. Mitteilung und Auslösen von außen wie oben.

### Wohin gehen die Mitteilungen einer Kachel?

Jede Kachel mit Mitteilungen (Haus verlassen / Ankommen, Fensterübersicht, Tor, Haushaltsgeräte, Alarmanlage,
Brandmeldeanlage) hat **„Mitteilung senden an“: App-Push · Telegram · WhatsApp** zum Ankreuzen. Ohne Auswahl
(ältere Kacheln) geht sie wie bisher über alle Wege, die unter ⚙ Allgemein eingerichtet sind.

### Kacheln kopieren

Im Bearbeiten-Modus Kachel antippen → **„Kopieren …“**: **wie viele** Kopien (1–30), **auf welche Seite** (auch auf einen
Lageplan – dort nebeneinander) und ob die Beschriftung **fortlaufend nummeriert** wird („Licht 1“ → Licht 2, 3, 4 …).
Die Kopien haben dieselben Datenpunkte und Einstellungen (auch dieselbe PIN) – danach je Kopie den Datenpunkt ändern
und **Speichern**. Zeitschaltuhren und die Verbindung zu Apple Home werden nicht mitkopiert.

### Verknüpfung (dieselbe Kachel an zwei Stellen)

Soll eine Kachel z. B. in der Übersicht **und** im Lageplan stehen, nicht zweimal anlegen, sondern im Lageplan eine
**„Verknüpfung zu einer anderen Kachel“** setzen und das Original auswählen. Sie zeigt genau das Original: gleiche
Datenpunkte und Einstellungen (Rückmeldung, „Prozent umdrehen“ …), gleiche PIN, gleiche **Zeitschaltuhr** und
Wind-/Regensperre – ändern muss man nur noch das Original. Eigen sind nur Position, Größe, Beschriftung (leer = vom
Original) und die Ebene im Lageplan. Wird das Original gelöscht, zeigt die Verknüpfung „Original fehlt“.

### Kameras

Kommen aus dem **livecam-Adapter**. SmartView holt die Bilder selbst und reicht sie weiter – so
funktionieren sie auch auf der HTTPS-Seite und über VPN. Kachel = Einzelbilder (1 pro Sekunde,
schont die Verbindungen), Vollbild = Video (MJPEG).

### Apple Home (homekit-easy) – nichts doppelt anlegen

Ist der Adapter **homekit-easy** installiert, hat jede Kachel für Licht/Schalter, Dimmer, Rollladen, Heizung,
Anzeige (Sensoren) und Kamera den Haken **„auch in Apple Home“** (bei Schaltern und Anzeigen mit Auswahl,
als was sie in Apple Home erscheinen, z. B. Licht, Steckdose, Temperatursensor, Kontakt). Beim Speichern
legt homekit-easy das Gerät an und hält es aktuell; Haken weg oder Kachel gelöscht = es verschwindet dort
wieder. Gibt es dieselbe Beschriftung auf mehreren Seiten (z. B. „Licht“), heißt das Gerät in Apple Home
„Seite Beschriftung“, z. B. „EG Licht“.

Das geht auch von homekit-easy aus: dort **„Aus SmartView …“** neben „＋ Gerät“ – die gewählten Kacheln
bekommen hier den Haken automatisch.

Wer zuerst mit homekit-easy angefangen hat: **✎ → „+ Kachel“ → „Aus homekit-easy übernehmen …“**, Geräte
anhaken, „Übernehmen“, „Speichern“. Die Kacheln bleiben mit dem Gerät verknüpft.

## Benutzer

Ohne Benutzer ist SmartView offen für jeden im Heimnetz (wie bisher). Mit Benutzern muss sich jedes
Gerät einmal anmelden und bleibt angemeldet, bis man im Menü auf **Abmelden** tippt.

Einrichten: Menü (⚙) → **Benutzer verwalten** → **+ Benutzer**. Der erste Benutzer ist immer
Administrator; wer ihn anlegt, ist danach gleich als dieser angemeldet. Pro Benutzer:

| Recht | Bedeutung |
| --- | --- |
| Administrator | sieht alles, darf bearbeiten (✎) und Benutzer verwalten |
| Darf schalten | ohne Haken nur ansehen (auch keine Zeitschaltuhren) |
| Klingel, Sprechanlage und Anrufliste | ohne Haken kein Klingel-Bild, keine Sprechstelle |
| Sichtbare Seiten | „Alle Seiten“ oder nur die angehakten |

Die Rechte prüft der ioBroker-Server, nicht nur die App: andere Seiten, deren Kameras und
Datenpunkte bekommt der Benutzer gar nicht zu sehen. Nach 5 falschen Passwörtern muss man warten.

Für den Touch-PC am besten einen eigenen Benutzer (z. B. „Touchpanel“) anlegen und dort einmal
anmelden. Passwort vergessen: in den Instanz-Einstellungen **Benutzer ausschalten (Notfall)**
anhaken, SmartView öffnen, neues Passwort setzen, Haken wieder entfernen.

Push-Mitteilungen gehen weiterhin an alle Geräte, auf denen sie aktiviert sind.

## iPhone: App und Mitteilungen

1. Am iPhone in **Safari** `http://<ioBroker-IP>:8098/zertifikat` öffnen → **Profil laden** →
   Einstellungen → Profil **installieren** → *Allgemein → Info → Zertifikatsvertrauenseinstellungen*
   → „SmartView CA“ **einschalten**.
2. `https://<ioBroker-IP>:8099/` öffnen → Teilen **□↑** → **Zum Home-Bildschirm**.
3. SmartView **vom Home-Bildschirm** starten → **⚙ → Mitteilungen aktivieren** → erlauben.
   **Test-Mitteilung senden** prüft alles.

Mitteilungen gehen von ioBroker über Apples Push-Dienst ans iPhone – auch im Mobilfunk, **ohne
VPN** (ioBroker braucht nur Internet). Zum Ansehen der Seite von unterwegs braucht es das VPN; in
der WireGuard-App „Bei Bedarf aktivieren“ (alles außer Heim-WLAN) macht das automatisch.

### Push-Regeln

Unter ⚙ **+ Mitteilung**: Datenpunkt, Bedingung (wird Ein / Aus / gleich / größer / kleiner /
ändert sich), Titel, Text (`{value}` = Wert) und welche Seite beim Antippen aufgeht. Gesendet wird
einmal, wenn die Bedingung eintritt.

Aus Skripten/Blockly/Logik: Datenpunkt `smartview.0.push.message` mit Text beschreiben oder mit
JSON `{"title": "Alarm", "text": "Garage offen", "page": "garage"}`.

### Meldungen (Liste der gesendeten Mitteilungen)

Jede gesendete Mitteilung (App-Push, Telegram, WhatsApp – aus Push-Regeln, Kacheln wie Fenster, Müll, Alarm,
Geräte oder `push.message`) steht im Menü ⚙ unter **„Meldungen“**, nach Tagen geordnet. Ein **Tipp auf eine
Push-Mitteilung** öffnet diese Liste, die angetippte Meldung ist markiert; gehört sie zu einer Seite, führt ein Knopf
dorthin. Neue Meldungen zeigt eine Zahl am ⚙-Knopf. Aufbewahrt werden sie so viele Tage wie beim Bearbeiten unter
⚙ → Mitteilungen eingestellt (Standard 7, 1–90), ältere verschwinden von selbst. Mit Benutzern sieht jeder nur
die Meldungen seiner Seiten.

**Außerhalb des WLANs:** Ist der ioBroker nicht erreichbar (z. B. am Handy unterwegs), zeigt SmartView nach
spätestens 10 Sekunden statt einer Fehlerseite **„Offline“** mit den Meldungen, die dieses Gerät per Push
empfangen hat.

### Länger als … / und zusätzlich …

Jede Mitteilung kann zusätzlich **„länger als … Minuten“** (erst senden, wenn die Bedingung so lange
ununterbrochen gilt, z. B. Fenster länger als 15 Minuten offen) und **„und zusätzlich wenn …“** (zweiter
Datenpunkt muss auch passen, z. B. Heizung an). Für mehr Logik: im Adapter **logik** den Baustein
„Mitteilung (Push)“ verwenden – er schickt über diese Instanz (Datenpunkt `smartview.0.push.message`).

### Echtes Zertifikat (Let's Encrypt) – nichts am iPhone installieren

Darf auf einem Handy kein Zertifikat installiert werden (z. B. Firmen-iPhone), kann SmartView ein
öffentliches Let's-Encrypt-Zertifikat verwenden. Dem vertraut jedes Gerät von selbst, und die
normalen Mitteilungen funktionieren. Es muss **kein Port** im Router geöffnet werden.

1. **Kostenloser Name bei DuckDNS:** auf duckdns.org anmelden, eine Subdomain anlegen
   (z. B. `meinhaus.duckdns.org`) und bei „current ip“ die **Heimnetz-Adresse des ioBroker**
   eintragen (z. B. `192.168.1.x`). Den **Token** von dort braucht der nächste Schritt.
   (Eine eigene Domain bei einem anderen Anbieter geht auch, wenn der acme-Adapter ihn unterstützt.)
2. **ioBroker-Adapter acme** installieren: E-Mail, Domain `meinhaus.duckdns.org`, Challenge
   **DNS-01** mit **DuckDNS** und dem Token, Sammlung (Collection) z. B. `default`.
   Der Adapter holt das Zertifikat und erneuert es selbst.
3. **SmartView-Instanz:** „Zertifikats-Sammlung des acme-Adapters“ = `default`, „Adresse des
   ioBroker-Servers“ = `meinhaus.duckdns.org`. Instanz neu starten.
4. **iPhone** (im WLAN): in Safari `https://meinhaus.duckdns.org:8099/` öffnen → Teilen →
   **Zum Home-Bildschirm** → von dort starten → ⚙ **Mitteilungen aktivieren**.

Firmen-Handys lassen verschlüsselte Verbindungen oft nur über den Standard-Port durch: dann in der
Instanz **Port (HTTPS) = 443** einstellen und `https://meinhaus.duckdns.org/` (ohne Port) öffnen.
Kommt im acme-Log „KeyID header contained an invalid account URL“, stammt das gespeicherte Konto vom
Testserver (Staging): acme-Instanz löschen, neu anlegen, Staging aus.

Lädt die Adresse im WLAN nicht, blockiert der Router Namen, die auf eine Heimnetz-Adresse zeigen
(DNS-Rebind-Schutz, z. B. FRITZ!Box: Heimnetz → Netzwerk → Netzwerkeinstellungen →
„DNS-Rebind-Schutz“) – dort `meinhaus.duckdns.org` als Ausnahme eintragen. Geräte, die das eigene
SmartView-Zertifikat installiert haben, öffnen SmartView dann ebenfalls über den neuen Namen.

### Telegram (ohne Zertifikat)

Für Handys, auf denen kein Zertifikat installiert werden darf (z. B. Firmen-iPhone), können die
Mitteilungen zusätzlich oder stattdessen über **Telegram** kommen:

1. In ioBroker den Adapter **telegram** installieren. In Telegram bei **@BotFather** mit `/newbot`
   einen Bot anlegen und den Token in der telegram-Instanz eintragen (dort auch ein Passwort setzen).
2. In Telegram den neuen Bot öffnen, `/start` senden und dann `/password <Passwort>` – das Wort
   `password` bleibt gleich, danach das Passwort aus der telegram-Instanz (z. B. `/password Sonne123`).
3. In SmartView: ✎ → ⚙ **Allgemein & Mitteilungen** → „Auch über Telegram senden“: `telegram.0`,
   optional Empfänger (Vorname oder Telegram-Benutzername) → **Telegram testen**.
4. Pro Mitteilung bei „Senden an“ die Haken **App**, **Telegram**, **WhatsApp** setzen.

Die Telegram-Nachricht enthält einen Link „In SmartView öffnen“ (zur gewählten Seite; funktioniert
im WLAN bzw. mit VPN). Optional schickt SmartView beim Läuten ein **Foto der Klingel-Kamera**.
`smartview.0.push.message` geht ebenfalls an Telegram.

### WhatsApp

Über den ioBroker-Adapter **whatsapp-cmb** (Dienst CallMeBot, für den privaten Gebrauch kostenlos):

1. Adapter **whatsapp-cmb** installieren. Wie man den API-Key von CallMeBot bekommt, steht in dessen
   Anleitung (Nummer von CallMeBot als Kontakt speichern, „I allow callmebot to send me messages“
   schicken). API-Key und eigene Nummer in der whatsapp-cmb-Instanz eintragen.
2. In SmartView: ✎ → ⚙ **Allgemein & Mitteilungen** → „Auch über WhatsApp senden“: `whatsapp-cmb.0`,
   optional eine andere Nummer → **WhatsApp testen**.
3. Pro Mitteilung den Haken **WhatsApp** setzen.

WhatsApp über CallMeBot kann **nur Text** – beim Läuten kommt „🔔 Es läutet“ ohne Foto (das Foto gibt
es per Telegram). Der Link in den Nachrichten öffnet SmartView (https, wenn das Let's-Encrypt-Zertifikat
verwendet wird).

## Touch-PC

`http://<ioBroker-IP>:8098/` im Browser (Vollbild über ⚙ → Vollbild bzw. Kiosk-Modus) oder in VIS-2
als HTML-Widget: `<iframe src="http://<ioBroker-IP>:8098/" style="width:100%;height:100%;border:0"></iframe>`.
Mit `?device=touch` bzw. `?device=phone` lässt sich die Darstellung erzwingen.


### Bildschirm aus / beim Klingeln an

Im Menü ⚙ (pro Gerät): **„Bildschirm aus nach“** nie / 1 / 2 / 5 / 10 / 30 / 60 Minuten ohne Berühren, und
**„Bildschirm jetzt ausschalten“**. Der Bildschirm wird dann schwarz; **ein Tipp weckt ihn** (der Tipp schaltet nichts),
**beim Klingeln geht er sofort an** und zeigt Kamera bzw. Sprechanlage. Während eines Anrufs geht er nicht aus.

Solange SmartView wach ist, hält es den Monitor per Wake-Lock an (Windows schaltet ihn dann nicht selbst ab); beim
Klingeln wird der Wake-Lock neu angefordert, was einen von Windows abgeschalteten Monitor wieder einschalten kann.
Der Wake-Lock braucht eine sichere Verbindung (https, oder http mit dem Edge-Flag
„unsafely-treat-insecure-origin-as-secure“ wie für das Mikrofon). Am zuverlässigsten: in Windows „Bildschirm
ausschalten“ auf **Nie** stellen und das Ausschalten SmartView überlassen.

Eine **Hardware-Taste** am Touch-PC geht auch, wenn sie wie eine Tastatur sendet: **Pos1 (Home)** = Bildschirm schwarz →
aufwecken, sonst offene Fenster schließen und zur Startseite; **Strg+Umschalt+Ende** = Bildschirm jetzt schwarz. Für den
LattePanda gibt es ein fertiges Arduino-Programm (Taste an D5 oder A1 / GND, einmal drücken = Monitor aus bzw. wieder an), siehe
`tools/linux-kiosk/ANLEITUNG.md` → „Home-Taste“.

### Monitor wecken, wenn Windows ihn ausgeschaltet hat

Hat Windows den Monitor schon ausgeschaltet, kann ihn ein Browser nicht mehr einschalten – eine Berührung schon. Das
kleine Hilfsprogramm `tools/monitor-wecker.ps1` macht genau das: Es fragt jede Sekunde SmartView
(`http://<ioBroker-IP>:8098/api/ring`), und wenn es läutet, bewegt es die Maus um ein Pixel hin und zurück – der
Monitor geht an, angeklickt wird nichts. Auch bei „Nicht stören“ geht der Monitor an (Bild ohne Ton); wer das nicht will, setzt `$WakeDuringDnd = $false`.

1. `monitor-wecker.ps1` und `monitor-wecker.cmd` auf den Touch-PC kopieren, z. B. nach `C:\SmartView`.
2. `monitor-wecker.ps1` mit dem Editor öffnen und oben `$SmartView` (Adresse von SmartView) und – falls ein
   Zugangsschlüssel gesetzt ist – `$Key` eintragen.
3. Test: `http://<ioBroker-IP>:8098/api/ring` im Browser öffnen → `{"ringing":false,"dnd":false}`.
4. Doppelklick auf `monitor-wecker.cmd` startet es unsichtbar. Für den Autostart: `Win + R` → `shell:startup` und
   dort eine Verknüpfung auf `monitor-wecker.cmd` anlegen.

Der Klingel-Datenpunkt ist der aus ⚙ Allgemein → Klingel (bzw. `livecam.N.intercom.ringing` der Sprechanlage).

### Schwacher Touch-PC: Linux statt Windows

Ist Windows auf dem Touch-PC zu langsam (z. B. 2 GB Speicher), gibt es eine schlanke Alternative: Ubuntu Server oder Debian
(ohne Desktop), das direkt in SmartView im Vollbild startet – mit Touch, Lautsprecher, Mikrofon und Wecken des Monitors beim Klingeln
(Linux-Version des Weckers). Schritt für Schritt: [`tools/linux-kiosk/ANLEITUNG.md`](tools/linux-kiosk/ANLEITUNG.md),
Einrichtung mit `tools/linux-kiosk/kiosk-setup.sh`.

### Müllabfuhr-Kachel

Kachel „Müllabfuhr“ zeigt die nächsten Abholtermine mit Farbe je Müllart (Restmüll grau, Bio braun, Altpapier rot,
Gelber Sack gelb, Glas grün …) und erinnert auf Wunsch am Vorabend (Push / Telegram / WhatsApp, z. B. 19:00).
Die Termine kommen aus einem **Kalender-Link (iCal)** – bei der **Müll App** (z. B. Klagenfurt, Ferlach und viele andere
Gemeinden): am PC <https://app.muellapp.com/web-reminder?channel=calendar> öffnen, Gemeinde, Adresse und Müllarten wählen,
im Reiter „Kalender Abo/Download“ die „Adresse zum Abonnieren“ kopieren und in der Kachel einfügen. Mehrere Kalender
(z. B. zwei Häuser) gehen in einer Kachel. Der Adapter lädt die Kalender alle 6 Stunden neu.

### Wetter-Kachel

Kachel „Wetter“ zeigt das Wetter jetzt (Symbol, Temperatur, gefühlt) und die nächsten Tage (2–7, Standard 5) mit
Höchst- / Tiefstwert und Regenwahrscheinlichkeit. Antippen öffnet die nächsten 24 Stunden, 7 Tage mit Regenmenge und
Böen sowie Luftfeuchte, Wind und Sonnenauf- / -untergang. Im Kachel-Dialog den **Ort** eintippen und „Suchen“ (z. B. für
ein zweites Haus); ohne Ort gilt der Standort aus den ioBroker-System-Einstellungen. Optional eine **eigene
Außentemperatur** (Wetterstation) – sie steht dann groß auf der Kachel.

Die Vorhersage kommt von [Open-Meteo](https://open-meteo.com/) (kostenlos, ohne Anmeldung, Daten CC BY 4.0). Der
ioBroker lädt sie alle 30 Minuten – in der Firewall muss der **ioBroker** `api.open-meteo.com` (Ortssuche:
`geocoding-api.open-meteo.com`) über HTTPS (443) erreichen.

### Von unterwegs ohne VPN (eigener VPS-Server, optional)

Mit einem eigenen Server im Internet (z. B. ein Debian-VPS) ist SmartView unter einer eigenen https-Adresse von
überall erreichbar: der ioBroker baut einen WireGuard-Tunnel zum Server auf (am Router wird nichts geöffnet), dort
leitet Caddy mit Let's-Encrypt-Zertifikat weiter. Von außen ist immer eine Anmeldung nötig – mit Passwort und Code aus der Authenticator-App
(Microsoft/Google Authenticator, einzurichten im Menü → „Zwei-Faktor für VPS-Zugriff“); optional sind Kacheln mit
PIN gesperrt oder es kann nur angesehen werden (Instanz-Einstellungen „Zugriff von außen“). Reden mit der
Sprechanlage geht von außen nicht. Schritt für Schritt: [`tools/remote/ANLEITUNG.md`](tools/remote/ANLEITUNG.md).

### Vollbild bleibt

⚙ → **„Vollbild (bleibt nach dem Sperren)“**: Wenn das Tablet sperrt, verlässt der Browser das Vollbild – das lässt
sich nicht verhindern, und zurück geht es nur nach einer Berührung. SmartView merkt sich (pro Gerät), dass Vollbild
gewünscht ist: **der erste Tipp nach dem Aufwecken schaltet wieder auf Vollbild** (und sonst nichts). Wer das Vollbild
selbst beendet (⚙ → „Vollbild beenden“, Esc, Zurück-Geste), bleibt draußen. Ganz ohne Tippen: SmartView als App
auf den Startbildschirm legen (Chrome/Edge: „Zum Startbildschirm hinzufügen“ bzw. „App installieren“) – dann gibt es
keine Browserleiste.

### An Bildschirm anpassen (jede Auflösung)

Normalerweise fließen die Kacheln je nach Breite (breiter Bildschirm = mehr Spalten). Soll eine Seite überall gleich
aussehen, im Seiten-Dialog **„An Bildschirm anpassen“** wählen:

- **Breite** – die Seite wird für die **Entwurfsbreite** angeordnet und dann so vergrößert/verkleinert (auch Schrift
  und Symbole), dass sie genau die Breite füllt; nach unten wird gescrollt.
- **Ganzer Bildschirm** – zusätzlich so klein, dass die ganze Seite ohne Scrollen sichtbar ist.

Das gibt es für **alle Seitenarten** (Kacheln, Liste, Grundriss – auch in den Bereichen rechts). Beim Grundriss werden Plan und Symbole gemeinsam
skaliert, die Symbole sind also auf jedem Bildschirm gleich groß im Verhältnis zum Plan (ohne die Option wird nur das
Bild kleiner, die Symbole nicht). Die Tasten − / + zoomen zusätzlich.

Die Entwurfsbreite am besten am Hauptgerät mit **„Breite dieses Bildschirms übernehmen“** setzen. Am Handy und im
Bearbeiten-Modus wird nicht skaliert.

**Nur auf einem Gerät anpassen:** im Seiten-Dialog „Anpassen gilt für: **nur dieses Gerät**“ – z. B. den Touch-PC anpassen
und am großen PC-Monitor die normale Ansicht lassen. Ohne Bearbeiten geht das auch im Menü ⚙ → „… anpassen (dieses Gerät)“:
wie für alle eingestellt / aus / Breite / ganzer Bildschirm. Gemerkt wird das im Browser des Geräts.

## Alte Geräte: SmartView Lite

Für alte Tablets, deren Browser SmartView nicht mehr kann (z. B. iPad 2/3/mini 1 mit iOS 9.3.5), gibt es eine einfache Seite:
`http://<ioBroker-IP>:8098/lite` (mit Zugangsschlüssel `…/lite?key=…`). Ein zu alter Browser wird von der normalen
Adresse automatisch dorthin geschickt.

- Seiten als Knöpfe oben, darunter die Kacheln als Zeilen mit großen Tasten
- Schalter (auch nur true / nur false / Taster), Dimmer (Aus − + Ein), Rollo (Auf / Stopp / Ab), Taste / Szene,
  Kacheln mit mehreren Einträgen (Zentralfunktionen), Werte, Mehrfach-Werte, Heizung (Soll − / +, Ist, Heizkreise), Überschriften
- Kameras als Bilder (alle 1,5 Sekunden ein neues, antippen = groß)
- **Anordnen** (oben, nur für Admins): Reihenfolge der Kacheln mit ▲ ▼ – gilt nur für Lite, die normale App bleibt, wie sie ist
- Benutzer, Rechte und PIN gelten wie in der App (PIN wird abgefragt)
- **Nicht** in Lite: Grundrisse, Kamera-Video, Sprechanlage, Energie-Fluss, Alarm, Zeitschaltuhr, Bearbeiten, Push-Mitteilungen

Tipp fürs Wand-iPad: in Safari öffnen → Teilen → „Zum Home-Bildschirm“; Einstellungen → Allgemein → Automatische Sperre: Nie;
Bedienungshilfen → Geführter Zugriff.

## Einstellungen

| Einstellung | Bedeutung |
| --- | --- |
| Port (HTTP) | Standard 8098 |
| HTTPS / Port (HTTPS) | eigenes Zertifikat, Standard 8099 – nötig für Mitteilungen |
| Zertifikats-Sammlung des acme-Adapters | optional: Let's-Encrypt-Zertifikat statt des eigenen (siehe oben) |
| Adresse des ioBroker-Servers | leer = automatisch; kommt auch ins Zertifikat |
| Zugriffsschlüssel | optional; dann auf jedem Gerät einmal mit `?key=…` öffnen |
| Bearbeiten erlauben | aus = Ansicht kann in der App nicht mehr geändert werden |
| Benutzer ausschalten (Notfall) | lässt alle ohne Anmeldung hinein, z. B. bei vergessenem Passwort |

Geschaltet werden können nur Datenpunkte, die in einer Kachel als Schalt-Datenpunkt eingetragen
sind. Ohne Benutzer kann sie jeder schalten, der SmartView öffnen kann – ohne Zugriffsschlüssel
jeder im Heimnetz.

Ansicht, hochgeladene Bilder, Zertifikat und angemeldete Geräte liegen im Datenverzeichnis der
Instanz (`layout.json`, `files/`, `certs.json`, `push.json`, `users.json` – Passwörter nur als Hash) und sind in der ioBroker-Sicherung
enthalten.

## Entwicklung

```
npm install
npm test
```

## Lizenz

MIT. Enthält [pdf.js](https://mozilla.github.io/pdf.js/) (Mozilla, Apache-2.0) in `www/vendor/`.
