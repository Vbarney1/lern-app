# Lern-App (PWA)

Kurze Lernrunden für unterwegs. Läuft im Browser, lässt sich auf dem iPhone
zum Home-Bildschirm hinzufügen und funktioniert offline.

## Aufbau

```
index.html, manifest.webmanifest, sw.js   App-Hülle, PWA-Manifest, Service Worker (offline)
css/style.css                             Gestaltung (hell/dunkel automatisch)
js/config.js                              ← Supabase-URL und -Key eintragen
js/app.js                                 Bildschirme: Fächerauswahl → Runde → Ergebnis
js/inhalte.js                             lädt Fächer und Fragen
js/wiederholung.js                        Spaced Repetition (Leitner-Boxen)
js/speicher.js                            lokaler Speicher + Offline-Warteschlange
js/sync.js                                Upload zu Supabase
js/fragetypen/                            ein Modul pro Fragetyp (bisher: karteikarte)
faecher/<fach>/fragen.json                ← Inhalte, ein Ordner pro Fach
faecher/index.json                        wird automatisch erzeugt, nicht von Hand bearbeiten
supabase/schema.sql                       SQL für die Datenbank
scripts/                                  lokaler Server, Index-Generator, Icon-Generator
start.cmd                                 Doppelklick = App lokal starten
```

## Neues Fach anlegen

1. Ordner anlegen, z. B. `faecher/mathe/` (Ordnername = Fach-ID; nur Kleinbuchstaben, Ziffern und `-`).
2. Darin `fragen.json` anlegen:

```json
{
  "name": "Mathe",
  "beschreibung": "Grundlagen",
  "symbol": "➗",
  "fragen": [
    { "id": "ma-001", "typ": "karteikarte", "vorderseite": "7 · 8 = ?", "rueckseite": "56" }
  ]
}
```

3. Die Seite neu laden. Bei laufendem `start.cmd` wird `faecher/index.json` automatisch neu erzeugt.

**Wichtig:** Ändere die `id` einer Frage nie nachträglich, denn der Lernfortschritt hängt an ihr.
Ordner, deren Name mit `_` beginnt, werden ignoriert (praktisch für Entwürfe).

**Stoff vorübergehend ausblenden:** `"ausgeblendeteThemen": ["regelung"]` im Fach blendet alle Fragen
mit diesem Thema aus (z. B. Kapitel, die in der Vorlesung noch nicht dran waren). Zum Freischalten
den Eintrag wieder entfernen – der Lernstand bleibt erhalten.

## Fragetypen

| `typ` | Was der Nutzer macht | Pflichtfelder |
|-------|----------------------|---------------|
| `karteikarte` | umdrehen, selbst bewerten | `vorderseite`, `rueckseite` |
| `auswahl` | eine von mehreren Antworten wählen (wird gemischt) | `frage`, `optionen`, `richtig` (Index) |
| `mehrfach` | alle richtigen Antworten ankreuzen (wird gemischt) | `frage`, `optionen`, `richtig` (Liste von Indizes, z. B. `[0, 2]`) |
| `matrix` | Matrix/Vektor/Zahl über Mini-Tastatur eingeben | `frage`, `loesung` (z. B. `[[0,-1],[1,0]]`, Zahl = `[[5]]`) |

Optional bei `auswahl`, `mehrfach` und `matrix`: `erklaerung` (wird nach der Antwort gezeigt),
`matrizen` (gegebene Matrizen anzeigen: `[{ "name": "A", "werte": [[1,2],[3,4]] }]`).
Bei `matrix` zusätzlich `beschriftung` (Name vor dem Eingabefeld), `tastatur`
(`"einfach"` = nur −1/0/1, `"voll"` = Ziffern; Standard: automatisch) und `toleranz`.

**Nachschlagen:** Ein Fach kann oben `"themen": { "inverse": { "titel": "…", "text": "…" } }`
enthalten. Fragen verweisen mit `"themen": ["inverse"]` darauf. Nach dem Antworten erscheint
dann „📖 Nachschlagen: …“ zum Aufklappen.

**Indizes:** `ᵃT_b`, `e_y` oder `T_neu` schreiben – angezeigt wird der Teil nach `_` tiefgestellt.

## Benutzerkonten

Jeder meldet sich mit E-Mail und Passwort an und hat seinen **eigenen Lernstand**, der in
Supabase liegt (auch auf einem neuen Gerät wieder da). Selbst-Registrierung ist aus.

**Neuen Kollegen hinzufügen:** Supabase → Authentication → Users → *Add user* → *Create new user*,
E-Mail + Passwort eintragen, *Auto Confirm User* anhaken. Zugangsdaten weitergeben – fertig.

**Rollen** (Tabelle `profile`): `admin` sieht zusätzlich Melden/Aussortieren, das
Feedback-Postfach und die Statistik. Alle anderen sind `nutzer` und können nur lernen.
Einrichtung: `supabase/03-benutzer.sql` im SQL Editor ausführen.

## Fragen melden / aussortieren (nur Admin)

Unter jeder Frage gibt es „⚑ Frage melden / aussortieren“. Die Frage verschwindet
dann aus den Runden (auf diesem Gerät), und das Feedback (Grund + Kommentar) landet
in der Supabase-Tabelle `feedback`. Auf der Startseite unter „Aussortierte Fragen“
kann man sie wieder aufnehmen.

Wird eine gemeldete Frage verbessert, bekommt sie eine **neue `id`** (z. B. `la-012b`),
damit sie wieder in den Runden auftaucht.

## Fragetypen erweitern

Jede Frage hat ein Feld `typ`. Für einen neuen Typ (z. B. Multiple Choice):

1. `js/fragetypen/multiple-choice.js` anlegen, nach dem Muster von `karteikarte.js`:
   `typ`, `istGueltig(frage)` und `zeige(frage, container, beiAntwort)`.
2. In `js/fragetypen/index.js` importieren und in `alleTypen` eintragen.
3. Die Datei in `sw.js` zur Liste `APP_DATEIEN` hinzufügen und `CACHE` hochzählen.

`beiAntwort({ richtig, details })` speichert automatisch. In `details` kann ein Typ
beliebige Zusatzinfos ablegen (z. B. die eingegebene Zahl); sie landen in der Spalte `details`.
Fragen mit unbekanntem Typ werden einfach übersprungen.

## Wiederholungslogik

Leitner-System in `js/wiederholung.js`:

| Box | nächste Wiederholung nach |
|-----|---------------------------|
| 0   | 10 Minuten (nicht gewusst) |
| 1   | 1 Tag  |
| 2   | 3 Tagen |
| 3   | 7 Tagen |
| 4   | 15 Tagen (Maximum, die Frage kommt immer wieder) |

„Gewusst“ bedeutet eine Box höher, „Nicht gewusst“ zurück auf Box 0.

Eine 10er-Runde mischt drei Töpfe mit festen Anteilen (`ANTEILE` in `js/wiederholung.js`):
2 × zuletzt falsch und wieder dran, 3 × Wiederholung, 5 × neu.
Ist ein Topf zu klein, füllen die anderen auf (zuletzt die Fragen, die als Nächstes dran wären).
So verdrängen Wiederholungen nach einer Pause nie die neuen Fragen.

---

## Supabase einrichten (Schritt für Schritt)

Ohne Supabase funktioniert die App auch, speichert dann aber nur lokal (oben rechts steht „lokal“).

### 1. Projekt anlegen
1. Auf <https://supabase.com> registrieren und anmelden.
2. **New project** anklicken.
3. Einen Namen vergeben (z. B. `lern-app`) und ein Datenbank-Passwort festlegen.
   Das Passwort gut aufbewahren, die App selbst braucht es nicht.
4. Eine Region wählen, z. B. **Central EU (Frankfurt)**, dann **Create new project**. Die Einrichtung dauert 1–2 Minuten.

### 2. Tabelle erstellen
1. Links im Menü **SQL Editor** öffnen, dann **New query**.
2. Den kompletten Inhalt von [`supabase/schema.sql`](supabase/schema.sql) einfügen.
3. **Run** klicken. Unten sollte „Success. No rows returned“ stehen.
4. Kontrolle: Unter **Table Editor** gibt es jetzt die Tabelle `antworten`.
5. Genauso [`supabase/02-feedback.sql`](supabase/02-feedback.sql) ausführen (Tabelle `feedback` für gemeldete Fragen).

Die Tabelle ist durch Row Level Security geschützt. Die App darf nur Antworten
*einfügen*, aber nichts lesen, ändern oder löschen.

### 3. Keys in die App eintragen
1. Links unten **Project Settings**, dann **API Keys** (bzw. **Data API**) öffnen.
2. Diese beiden Werte kopieren:
   - die **Project URL**, z. B. `https://abcdefghijkl.supabase.co`
     (steht unter *Data API* bzw. oben auf der Projektseite)
   - den **Publishable key** (`sb_publishable_…`).
     Bei älteren Projekten heißt er **anon public** (beginnt mit `eyJ…`).
3. In [`js/config.js`](js/config.js) eintragen:

```js
export const SUPABASE_URL = 'https://abcdefghijkl.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_xxxxxxxx';
```

> ⚠️ Niemals den **secret**- bzw. **service_role**-Key eintragen, denn der hat vollen Zugriff.
> Der Publishable-Key darf öffentlich sein, die Rechte regelt die Policy aus `schema.sql`.

### 4. Testen
App neu laden und eine Runde spielen. Oben rechts sollte kurz „Sync …“ und dann
„✓ synchron“ erscheinen. Im **Table Editor**, Tabelle `antworten`, siehst du die Zeilen.
Steht dort „⚠ … offen“, zeigt ein langer Druck bzw. Mouseover auf die Anzeige die Fehlermeldung.

---

## Lokal starten

Doppelklick auf **`start.cmd`** und dann im Browser <http://localhost:8080/> öffnen.
Zum Beenden das Fenster schließen. Es muss nichts installiert werden, das Skript nutzt Windows PowerShell.

Tipp: In Chrome/Edge mit F12 → **Application** siehst du Service Worker, Cache und `localStorage`.

## Aufs iPhone bringen

Service Worker (und damit Offline-Betrieb) funktionieren nur über **HTTPS**.
Die App wird deshalb über **GitHub Pages** veröffentlicht (kostenlos, öffentliches Repository),
genau wie die Kalender-App.

1. Auf dem iPhone in **Safari** die Pages-Adresse öffnen (`https://vbarney1.github.io/<repo-name>/`).
2. Auf **Teilen** (□↑) tippen, dann **Zum Home-Bildschirm**.
3. Die App einmal mit Netz vom Home-Bildschirm starten. Danach geht sie auch offline.

**Updates:**
1. Neues Fach oder neue Fragen? Erst einmal `start.cmd` ausführen, damit `faecher/index.json` aktuell ist.
2. Committen und pushen. Nach 1–2 Minuten ist die neue Version online.

Die App lädt neue Inhalte im Hintergrund. Sichtbar werden sie beim **übernächsten** Öffnen.
Das ist gewollt, damit der Start im Funkloch schnell bleibt.

## Bekannte Grenzen (Grundgerüst)

- Für die erste Anmeldung braucht man Internet; danach geht alles auch offline.
- iOS kann Daten von Web-Apps löschen, die wochenlang nicht geöffnet wurden. Dann einfach
  neu anmelden – der Lernstand wird aus Supabase wiederhergestellt.
