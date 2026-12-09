// Datenabgleich mit Supabase (REST-API, ohne Zusatzbibliothek), als angemeldeter Benutzer.
//
// 1. Hochladen: Jede Antwort landet zuerst in der lokalen Warteschlange und wird
//    hochgeladen, sobald Netz und ein gültiges Login da sind. Jede Antwort hat eine
//    feste ID → doppeltes Hochladen schadet nicht (409 "schon vorhanden" = Erfolg).
// 2. Herunterladen: Der Lernstand wird aus ALLEN eigenen Antworten in Supabase
//    (plus noch nicht hochgeladenen) neu berechnet – so ist er auf jedem Gerät gleich.

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { leseWarteschlange, entferneAusWarteschlange, ersetzeFortschritt } from './speicher.js';
import { datenKopfzeilen, istAngemeldet, sitzung } from './auth.js';
import { fortschrittAusAntworten } from './wiederholung.js';

const PAKET_GROESSE = 100;
const SEITEN_GROESSE = 1000;
let laeuft = false;
let letzterFehler = null;
const beobachter = new Set();
const lernstandBeobachter = new Set();

const basis = () => SUPABASE_URL.replace(/\/+$/, '');

export function istKonfiguriert() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

export function beiStatusAenderung(fn) {
  beobachter.add(fn);
  fn(status());
}

export function beiLernstandGeladen(fn) {
  lernstandBeobachter.add(fn);
}

function status() {
  return {
    konfiguriert: istKonfiguriert(),
    angemeldet: istAngemeldet(),
    online: navigator.onLine,
    offen: leseWarteschlange().length,
    laeuft,
    fehler: letzterFehler,
  };
}

function melde() {
  const s = status();
  beobachter.forEach((fn) => fn(s));
}

// Alle Zeilen einer Abfrage holen (Supabase liefert höchstens 1000 pro Anfrage).
export async function holeAlle(tabelleMitAbfrage) {
  const kopf = await datenKopfzeilen();
  if (!kopf) throw new Error('Nicht angemeldet oder offline.');
  const zeilen = [];
  for (let start = 0; ; start += SEITEN_GROESSE) {
    const antwort = await fetch(`${basis()}/rest/v1/${tabelleMitAbfrage}`, {
      headers: { ...kopf, Range: `${start}-${start + SEITEN_GROESSE - 1}` },
    });
    if (!antwort.ok) throw new Error(`Supabase ${antwort.status}: ${await antwort.text()}`);
    const seite = await antwort.json();
    zeilen.push(...seite);
    if (seite.length < SEITEN_GROESSE) return zeilen;
  }
}

let letzteFehlermeldung = '';
async function sende(tabelle, datensaetze, kopf) {
  const antwort = await fetch(`${basis()}/rest/v1/${tabelle}`, {
    method: 'POST',
    headers: { ...kopf, Prefer: 'return=minimal' },
    body: JSON.stringify(datensaetze),
  });
  letzteFehlermeldung = antwort.ok ? '' : await antwort.text();
  return antwort.status;
}

function pruefe(status) {
  if (status < 200 || status >= 300) throw new Error(`Supabase ${status}: ${letzteFehlermeldung}`);
}

export async function synchronisiere() {
  if (laeuft || !istKonfiguriert() || !navigator.onLine || !istAngemeldet()) return melde();
  laeuft = true;
  melde();
  try {
    const kopf = await datenKopfzeilen();
    if (!kopf) throw new Error('Anmeldung abgelaufen – bitte neu anmelden.');

    // Jede Tabelle für sich – ein Fehler bei einer Tabelle blockiert die anderen nicht.
    const tabelleVon = (d) => d._tabelle ?? 'antworten';
    const tabellen = [...new Set(leseWarteschlange().map(tabelleVon))];
    const fehler = [];
    for (const tabelle of tabellen) {
      try {
        let offen = leseWarteschlange().filter((d) => tabelleVon(d) === tabelle);
        while (offen.length) {
          const paket = offen.slice(0, PAKET_GROESSE).map(({ _tabelle, ...rest }) => rest);
          const status = await sende(tabelle, paket, kopf);
          if (status === 409) {
            // Mindestens ein Datensatz ist schon in Supabase. Dann einzeln senden; 409 heißt "schon da".
            for (const einzeln of paket) {
              const s = await sende(tabelle, [einzeln], kopf);
              if (s !== 409) pruefe(s);
            }
          } else {
            pruefe(status);
          }
          entferneAusWarteschlange(paket.map((d) => d.id));
          offen = leseWarteschlange().filter((d) => tabelleVon(d) === tabelle);
        }
      } catch (e) {
        fehler.push(`${tabelle}: ${e.message}`);
      }
    }
    letzterFehler = fehler.length ? fehler.join(' | ') : null;
    if (fehler.length) console.warn('Sync teilweise fehlgeschlagen – nächster Versuch später.', fehler);
  } catch (e) {
    letzterFehler = e.message;
    console.warn('Sync fehlgeschlagen – nächster Versuch später.', e);
  } finally {
    laeuft = false;
    melde();
  }
}

// Lernstand aus der Cloud neu berechnen (eigene Antworten + noch nicht hochgeladene).
export async function ladeLernstand() {
  if (!istKonfiguriert() || !navigator.onLine || !istAngemeldet()) return false;
  try {
    const ich = sitzung().user_id;
    const ausDerCloud = await holeAlle(
      `antworten?select=id,fach_id,frage_id,richtig,beantwortet_am&user_id=eq.${ich}&order=beantwortet_am.asc,id.asc`,
    );
    const bekannt = new Set(ausDerCloud.map((a) => a.id));
    const lokal = leseWarteschlange().filter((d) => (d._tabelle ?? 'antworten') === 'antworten' && !bekannt.has(d.id));
    ersetzeFortschritt(fortschrittAusAntworten([...ausDerCloud, ...lokal]));
    lernstandBeobachter.forEach((fn) => fn());
    return true;
  } catch (e) {
    console.warn('Lernstand konnte nicht geladen werden.', e);
    return false;
  }
}

// Automatisch synchronisieren: beim Start, wenn das Netz zurückkommt,
// wenn die App wieder in den Vordergrund kommt und alle 2 Minuten.
export function starteAutoSync() {
  const komplett = async () => {
    await synchronisiere();
    await ladeLernstand();
  };
  window.addEventListener('online', komplett);
  window.addEventListener('offline', melde);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') komplett();
  });
  setInterval(synchronisiere, 2 * 60 * 1000);
  komplett();
}
