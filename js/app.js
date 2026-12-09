// Einstiegspunkt: Bildschirme (Fächerauswahl → Lernrunde → Ergebnis, Aussortiert).

import { el } from './dom.js';
import { RUNDEN_GROESSE } from './config.js';
import { ladeFaecherListe, ladeFach } from './inhalte.js';
import { holeFragetyp, frageText } from './fragetypen/index.js';
import { stelleRundeZusammen, statistik, naechsterStand, schluessel } from './wiederholung.js';
import {
  geraetId, neueId, leseFortschritt, setzeStand, reiheEin, bitteUmDauerhaftenSpeicher,
  leseAussortiert, sortiereAus, nimmWiederAuf, leseWarteschlange, wechsleBenutzer,
} from './speicher.js';
import {
  synchronisiere, starteAutoSync, beiStatusAenderung, ladeLernstand, beiLernstandGeladen, holeAlle,
} from './sync.js';
import { anmelden, abmelden, istAngemeldet, istAdmin, sitzung, aktualisiereRolle } from './auth.js';

const app = document.getElementById('app');
const titel = document.getElementById('titel');
const zurueck = document.getElementById('zurueck');
const syncAnzeige = document.getElementById('sync-status');

const GRUENDE = ['Fehlerhaft / falsch', 'Unverständlich', 'Zu leicht', 'Zu schwer', 'Unbrauchbar / irrelevant', 'Sonstiges'];

zurueck.addEventListener('click', () => zeigeStart());

let aktuelleSeite = '';

function setzeKopf(text, mitZurueck, seite = '') {
  titel.textContent = text;
  zurueck.hidden = !mitZurueck;
  aktuelleSeite = seite;
}

// Fächer laden (für Start, Statistik …)
async function ladeAlleFaecher() {
  const metas = await ladeFaecherListe();
  const ergebnisse = await Promise.allSettled(metas.map(ladeFach));
  return metas.map((meta, i) => ({
    meta,
    fach: ergebnisse[i].status === 'fulfilled' ? ergebnisse[i].value : null,
  }));
}

// Fragen eines Fachs ohne die aussortierten.
function aktiveFragen(fach) {
  const aus = leseAussortiert();
  return fach.fragen.filter((f) => !aus[schluessel(fach.id, f.id)]);
}

// ---------------------------------------------------------------
// Startseite: Fächerauswahl
// ---------------------------------------------------------------
async function zeigeStart() {
  if (!istAngemeldet()) return zeigeAnmeldung();
  setzeKopf('Lernen', false, 'start');
  if (!app.querySelector('.faecher')) app.replaceChildren(el('p', { class: 'hinweis' }, 'Lade Fächer …'));

  let faecher;
  try {
    faecher = await ladeAlleFaecher();
  } catch (e) {
    app.replaceChildren(el('p', { class: 'fehler' }, 'Fächer konnten nicht geladen werden: ', e.message));
    return;
  }

  if (!faecher.length) {
    app.replaceChildren(el('p', { class: 'hinweis' }, 'Noch keine Fächer vorhanden. Lege einen Ordner unter /faecher an.'));
    return;
  }

  raeumeAussortierteAuf(faecher);

  const fortschritt = leseFortschritt();
  const liste = el('ul', { class: 'faecher' });
  for (const { meta, fach } of faecher) {
    if (!fach) {
      liste.append(el('li', { class: 'fach fach--fehler' }, `${meta.name}: Datei fehlerhaft`));
      continue;
    }
    const s = statistik(fach.id, aktiveFragen(fach), fortschritt);
    liste.append(el('li', {},
      el('button', { class: 'fach', type: 'button', onclick: () => starteRunde(fach) },
        el('span', { class: 'fach__symbol', 'aria-hidden': 'true' }, fach.symbol || '📚'),
        el('span', { class: 'fach__text' },
          el('strong', {}, fach.name),
          el('small', {}, `${s.gesamt} Fragen · ${s.neu} neu · ${s.faellig} zum Wiederholen`)),
        el('span', { class: 'fach__pfeil', 'aria-hidden': 'true' }, '›'))));
  }

  if (aktuelleSeite !== 'start') return; // inzwischen woandershin gewechselt
  app.replaceChildren(el('h2', {}, 'Fach wählen'), liste);

  // Admin-Bereich (nur für dich)
  if (istAdmin()) {
    const anzahlAus = Object.keys(leseAussortiert()).length;
    app.append(el('div', { class: 'adminleiste' },
      el('h2', {}, 'Admin'),
      el('button', { class: 'knopf knopf--zweit', type: 'button', onclick: zeigeFeedbackPostfach }, '📬 Feedback-Postfach'),
      el('button', { class: 'knopf knopf--zweit', type: 'button', onclick: zeigeStatistik }, '📊 Statistik'),
      anzahlAus ? el('button', { class: 'knopf knopf--zweit', type: 'button', onclick: zeigeAussortierte },
        `🗂 Aussortierte Fragen (${anzahlAus})`) : null));
  }

  app.append(el('p', { class: 'konto' },
    `Angemeldet als ${sitzung()?.email ?? '?'} · `,
    el('button', { class: 'textknopf textknopf--inline', type: 'button', onclick: frageAbmelden }, 'Abmelden')));
}

// ---------------------------------------------------------------
// Anmeldung
// ---------------------------------------------------------------
function zeigeAnmeldung(meldung = '') {
  setzeKopf('Anmelden', false, 'anmeldung');
  const email = el('input', { class: 'eingabe', type: 'email', autocomplete: 'username', placeholder: 'E-Mail', required: true });
  const passwort = el('input', { class: 'eingabe', type: 'password', autocomplete: 'current-password', placeholder: 'Passwort', required: true });
  const fehler = el('p', { class: 'fehler' }, meldung);
  const knopf = el('button', { class: 'knopf', type: 'submit' }, 'Anmelden');

  const formular = el('form', { class: 'anmeldung', onsubmit: async (e) => {
    e.preventDefault();
    knopf.disabled = true;
    knopf.textContent = 'Melde an …';
    fehler.textContent = '';
    try {
      const s = await anmelden(email.value.trim(), passwort.value);
      wechsleBenutzer(s.user_id);
      await synchronisiere();
      await ladeLernstand();
      zeigeStart();
    } catch (err) {
      fehler.textContent = err.message;
      knopf.disabled = false;
      knopf.textContent = 'Anmelden';
    }
  } },
  el('p', { class: 'hinweis' }, 'Melde dich mit den Zugangsdaten an, die du bekommen hast.'),
  email, passwort, fehler, knopf);

  app.replaceChildren(formular);
}

async function frageAbmelden() {
  const offen = leseWarteschlange().length;
  const text = offen
    ? `Es gibt noch ${offen} nicht hochgeladene Antwort(en). Beim Abmelden gehen sie verloren. Trotzdem abmelden?`
    : 'Wirklich abmelden?';
  if (!confirm(text)) return;
  await abmelden();
  zeigeAnmeldung();
}

// ---------------------------------------------------------------
// Admin: Feedback-Postfach und Statistik
// ---------------------------------------------------------------
async function zeigeFeedbackPostfach() {
  setzeKopf('Feedback', true, 'feedback');
  app.replaceChildren(el('p', { class: 'hinweis' }, 'Lade Feedback …'));
  try {
    const eintraege = await holeAlle('feedback?select=frage_id,frage_text,grund,kommentar,erstellt_am&order=erstellt_am.desc');
    if (aktuelleSeite !== 'feedback') return;
    if (!eintraege.length) return app.replaceChildren(el('p', { class: 'hinweis' }, 'Noch kein Feedback vorhanden.'));
    app.replaceChildren(
      el('p', { class: 'hinweis' }, `${eintraege.length} Meldung(en). Sag Claude „schau ins Feedback“, dann werden die Fragen verbessert.`),
      el('ul', { class: 'aussortiert' }, eintraege.map((e) => el('li', { class: 'aussortiert__eintrag' },
        el('strong', {}, e.frage_text || e.frage_id),
        el('small', {}, `${e.frage_id} · ${e.grund} · ${new Date(e.erstellt_am).toLocaleDateString('de-DE')}`),
        e.kommentar ? el('p', { class: 'aussortiert__kommentar' }, `„${e.kommentar}“`) : null))),
    );
  } catch (e) {
    app.replaceChildren(el('p', { class: 'fehler' }, 'Feedback konnte nicht geladen werden (offline?). ', e.message));
  }
}

async function zeigeStatistik() {
  setzeKopf('Statistik', true, 'statistik');
  app.replaceChildren(el('p', { class: 'hinweis' }, 'Lade Statistik …'));
  try {
    const [antworten, faecher] = await Promise.all([
      holeAlle('antworten?select=fach_id,frage_id,richtig,user_id&user_id=not.is.null'),
      ladeAlleFaecher(),
    ]);
    if (aktuelleSeite !== 'statistik') return;

    const texte = new Map();
    for (const { fach } of faecher) if (fach) for (const f of fach.fragen) texte.set(schluessel(fach.id, f.id), { fach: fach.name, text: frageText(f) });

    const proFrage = new Map();
    const proNutzer = new Map();
    for (const a of antworten) {
      const key = schluessel(a.fach_id, a.frage_id);
      const s = proFrage.get(key) ?? { gesamt: 0, falsch: 0 };
      s.gesamt++;
      if (!a.richtig) s.falsch++;
      proFrage.set(key, s);
      proNutzer.set(a.user_id, (proNutzer.get(a.user_id) ?? 0) + 1);
    }

    const schwierig = [...proFrage.entries()]
      .filter(([key, s]) => s.gesamt >= 3 && texte.has(key))
      .map(([key, s]) => ({ key, ...s, quote: s.falsch / s.gesamt }))
      .sort((a, b) => b.quote - a.quote || b.gesamt - a.gesamt)
      .slice(0, 15);

    const ich = sitzung()?.user_id;
    const nutzerZeilen = [...proNutzer.entries()].sort((a, b) => b[1] - a[1])
      .map(([id, n], i) => el('li', {}, `${id === ich ? 'Du' : `Nutzer ${i + 1}`}: ${n} Antworten`));

    app.replaceChildren(
      el('div', { class: 'aufgabe' },
        el('p', { class: 'aufgabe__text' }, `${antworten.length} Antworten von ${proNutzer.size} Nutzer(n)`),
        el('ul', { class: 'statliste' }, nutzerZeilen)),
      el('h2', {}, 'Am häufigsten falsch (ab 3 Antworten)'),
      schwierig.length
        ? el('ul', { class: 'aussortiert' }, schwierig.map((s) => el('li', { class: 'aussortiert__eintrag' },
          el('strong', {}, texte.get(s.key).text),
          el('small', {}, `${texte.get(s.key).fach} · ${Math.round(s.quote * 100)} % falsch (${s.falsch} von ${s.gesamt})`))))
        : el('p', { class: 'hinweis' }, 'Noch zu wenige Antworten.'),
    );
  } catch (e) {
    app.replaceChildren(el('p', { class: 'fehler' }, 'Statistik konnte nicht geladen werden (offline?). ', e.message));
  }
}

// Aussortierte Einträge entfernen, deren Frage es nicht mehr gibt
// (z. B. weil sie verbessert wurde und eine neue ID bekommen hat).
function raeumeAussortierteAuf(faecher) {
  const geladen = new Map(faecher.filter((x) => x.fach).map((x) => [x.fach.id, new Set(x.fach.fragen.map((f) => f.id))]));
  for (const [key, e] of Object.entries(leseAussortiert())) {
    const ids = geladen.get(e.fachId);
    if (ids && !ids.has(e.frageId)) nimmWiederAuf(key);
  }
}

// ---------------------------------------------------------------
// Lernrunde
// ---------------------------------------------------------------
function starteRunde(fach) {
  const fragen = stelleRundeZusammen(fach.id, aktiveFragen(fach), leseFortschritt(), RUNDEN_GROESSE);
  setzeKopf(fach.name, true);
  if (!fragen.length) {
    app.replaceChildren(el('p', { class: 'hinweis' }, 'Dieses Fach enthält keine (aktiven) Fragen.'));
    return;
  }
  zeigeFrage({ fach, fragen, index: 0, richtig: 0 });
}

function zeigeFrage(runde) {
  if (runde.index >= runde.fragen.length) return zeigeErgebnis(runde);

  const frage = runde.fragen[runde.index];
  const buehne = el('div', { class: 'buehne' });
  const meldeKnopf = el('button', { class: 'textknopf textknopf--leise', type: 'button',
    onclick: () => meldeKnopf.replaceWith(meldeFormular(runde, frage, meldeKnopf)) }, '⚑ Frage melden / aussortieren');

  app.replaceChildren(
    el('div', { class: 'balken' },
      el('div', { class: 'balken__fuellung', style: `width:${(runde.index / runde.fragen.length) * 100}%` })),
    el('p', { class: 'zaehler' }, `Frage ${runde.index + 1} von ${runde.fragen.length}`),
    buehne,
    istAdmin() ? meldeKnopf : null,
  );
  window.scrollTo(0, 0);

  let erledigt = false;
  holeFragetyp(frage.typ).zeige(frage, buehne, ({ richtig, details }) => {
    if (erledigt) return; // doppelte Taps ignorieren
    erledigt = true;
    erfasseAntwort(runde.fach.id, frage, richtig, details);
    if (richtig) runde.richtig++;
    runde.index++;
    zeigeFrage(runde);
  });
}

function erfasseAntwort(fachId, frage, richtig, details) {
  const jetzt = Date.now();
  const key = schluessel(fachId, frage.id);

  // 1. Wiederholungs-Stand lokal aktualisieren
  setzeStand(key, naechsterStand(leseFortschritt()[key], richtig, jetzt));

  // 2. Antwort für Supabase vormerken (Spaltennamen = Tabelle "antworten")
  reiheEin({
    id: neueId(),
    geraet_id: geraetId(),
    fach_id: fachId,
    frage_id: frage.id,
    frage_typ: frage.typ,
    richtig: Boolean(richtig),
    details: details ?? null,
    beantwortet_am: new Date(jetzt).toISOString(),
  });

  // 3. Hochladen versuchen (klappt offline einfach später)
  synchronisiere();
}

// ---------------------------------------------------------------
// Frage melden → Feedback an Supabase (optional zusätzlich aussortieren)
// ---------------------------------------------------------------
function meldeFormular(runde, frage, meldeKnopf) {
  let grund = null;
  const chips = GRUENDE.map((g) => el('button', { class: 'chip', type: 'button', onclick: () => {
    grund = g;
    chips.forEach((c) => c.classList.toggle('chip--aktiv', c.textContent === g));
    senden.disabled = false;
  } }, g));
  const kommentar = el('textarea', { class: 'kommentar', rows: '3',
    placeholder: 'Was stört dich? (optional – hilft beim Verbessern)' });
  const senden = el('button', { class: 'knopf', type: 'button', disabled: true, onclick: absenden },
    'Feedback senden');
  const aussortieren = el('input', { type: 'checkbox', onchange: () => {
    senden.textContent = aussortieren.checked ? 'Aussortieren & Feedback senden' : 'Feedback senden';
  } });

  const formular = el('div', { class: 'meldung' },
    el('strong', {}, 'Feedback zu dieser Frage'),
    el('div', { class: 'chips' }, chips),
    kommentar,
    el('label', { class: 'haekchen' }, aussortieren, ' Frage nicht mehr anzeigen (aussortieren)'),
    el('div', { class: 'knopfspalte' },
      senden,
      el('button', { class: 'knopf knopf--zweit', type: 'button', onclick: () => formular.replaceWith(meldeKnopf) }, 'Abbrechen')));
  return formular;

  function absenden() {
    const fachId = runde.fach.id;
    const text = frageText(frage);
    const notiz = kommentar.value.trim();
    reiheEin({
      id: neueId(),
      geraet_id: geraetId(),
      fach_id: fachId,
      frage_id: frage.id,
      frage_text: text,
      grund,
      kommentar: notiz || null,
      erstellt_am: new Date().toISOString(),
    }, 'feedback');
    synchronisiere();

    // Nur Feedback: Frage bleibt, kurze Bestätigung statt Formular.
    if (!aussortieren.checked) {
      formular.replaceWith(el('p', { class: 'hinweis bestaetigung' }, '✓ Danke! Feedback gespeichert – die Frage bleibt in deinen Runden.'));
      return;
    }

    // Aussortieren: Frage merken, aus der laufenden Runde nehmen, nächste anzeigen.
    sortiereAus(schluessel(fachId, frage.id), {
      fachId, fachName: runde.fach.name, frageId: frage.id, text, grund, kommentar: notiz, zeit: Date.now(),
    });
    runde.fragen.splice(runde.index, 1);
    if (!runde.fragen.length) return zeigeStart();
    zeigeFrage(runde);
  }
}

function zeigeAussortierte() {
  setzeKopf('Aussortiert', true);
  const eintraege = Object.entries(leseAussortiert()).sort((a, b) => b[1].zeit - a[1].zeit);
  if (!eintraege.length) return zeigeStart();

  app.replaceChildren(
    el('p', { class: 'hinweis' }, 'Diese Fragen kommen nicht mehr in deinen Runden vor. Dein Feedback wurde (bzw. wird) an Supabase gesendet.'),
    el('ul', { class: 'aussortiert' }, eintraege.map(([key, e]) => el('li', { class: 'aussortiert__eintrag' },
      el('strong', {}, e.text),
      el('small', {}, `${e.fachName ?? e.fachId} · ${e.grund}`),
      e.kommentar ? el('p', { class: 'aussortiert__kommentar' }, `„${e.kommentar}“`) : null,
      el('button', { class: 'knopf knopf--zweit', type: 'button', onclick: () => { nimmWiederAuf(key); zeigeAussortierte(); } },
        'Wieder aufnehmen')))),
  );
}

function zeigeErgebnis(runde) {
  const { fach, fragen, richtig } = runde;
  app.replaceChildren(
    el('div', { class: 'ergebnis' },
      el('p', { class: 'ergebnis__zahl' }, `${richtig} / ${fragen.length}`),
      el('p', {}, richtig === fragen.length ? 'Alles richtig!' : 'Richtig in dieser Runde')),
    el('div', { class: 'knopfspalte' },
      el('button', { class: 'knopf', type: 'button', onclick: () => starteRunde(fach) }, 'Noch eine Runde'),
      el('button', { class: 'knopf knopf--zweit', type: 'button', onclick: () => zeigeStart() }, 'Zur Fächerauswahl')),
  );
}

// ---------------------------------------------------------------
// Sync-Anzeige oben rechts
// ---------------------------------------------------------------
beiStatusAenderung((s) => {
  let text = '';
  let hinweis = '';
  if (!s.konfiguriert) {
    text = 'lokal';
    hinweis = 'Supabase ist noch nicht eingerichtet (js/config.js). Antworten werden nur lokal gespeichert.';
  } else if (!s.angemeldet) {
    text = '';
  } else if (s.laeuft) {
    text = 'Sync …';
  } else if (!s.online) {
    text = s.offen ? `offline · ${s.offen} offen` : 'offline';
  } else if (s.fehler) {
    text = `⚠ ${s.offen} offen`;
    hinweis = s.fehler;
  } else if (s.offen) {
    text = `${s.offen} offen`;
  } else {
    text = '✓ synchron';
  }
  syncAnzeige.textContent = text;
  syncAnzeige.title = hinweis;
});

// ---------------------------------------------------------------
// Start
// ---------------------------------------------------------------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service Worker nicht registriert:', e));
}
// Neuer Lernstand aus der Cloud → Startseite aktualisieren (nur wenn sie gerade offen ist).
beiLernstandGeladen(() => { if (aktuelleSeite === 'start') zeigeStart(); });

bitteUmDauerhaftenSpeicher();
if (istAngemeldet()) {
  wechsleBenutzer(sitzung().user_id);
  aktualisiereRolle().then(() => { if (aktuelleSeite === 'start') zeigeStart(); });
}
starteAutoSync();
zeigeStart();
