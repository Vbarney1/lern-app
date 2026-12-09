// Wiederholungslogik (Spaced Repetition) nach dem Leitner-Prinzip.
//
// Jede Frage liegt in einer "Box". Gewusst → eine Box höher (längere Pause),
// nicht gewusst → zurück in Box 0 (kommt bald wieder).
// Die längste Pause ist begrenzt (60 Tage) – keine Frage verschwindet ganz.
//
// Stand pro Frage: { box, faellig, zuletzt, richtig, falsch }  (Zeiten in ms)

const MINUTE = 60 * 1000;
const TAG = 24 * 60 * MINUTE;

// Pause nach einer Antwort, je nach erreichter Box.
export const INTERVALLE = [
  10 * MINUTE, // Box 0: nicht gewusst → gleich nochmal
  1 * TAG,
  3 * TAG,
  7 * TAG,
  16 * TAG,
  35 * TAG,
  60 * TAG, // Obergrenze: spätestens alle 2 Monate
];

export function schluessel(fachId, frageId) {
  return `${fachId}/${frageId}`;
}

export function naechsterStand(stand, richtig, jetzt = Date.now()) {
  const alt = stand ?? { box: 0, richtig: 0, falsch: 0 };
  const box = richtig ? Math.min(stand ? alt.box + 1 : 1, INTERVALLE.length - 1) : 0;
  return {
    box,
    faellig: jetzt + INTERVALLE[box],
    zuletzt: jetzt,
    richtig: alt.richtig + (richtig ? 1 : 0),
    falsch: alt.falsch + (richtig ? 0 : 1),
  };
}

// Lernstand aus einer Liste von Antworten berechnen (chronologisch abspielen).
// antworten: [{ fach_id, frage_id, richtig, beantwortet_am }]
export function fortschrittAusAntworten(antworten) {
  const sortiert = [...antworten].sort((a, b) => Date.parse(a.beantwortet_am) - Date.parse(b.beantwortet_am));
  const fortschritt = {};
  for (const a of sortiert) {
    const key = schluessel(a.fach_id, a.frage_id);
    fortschritt[key] = naechsterStand(fortschritt[key], a.richtig, Date.parse(a.beantwortet_am));
  }
  return fortschritt;
}

// Anteile einer Runde, solange es von allem genug gibt (bei 10 Fragen: 2 / 3 / 5).
export const ANTEILE = { falsch: 0.2, wiederholen: 0.3, neu: 0.5 };

// Stellt eine Lernrunde aus drei Töpfen zusammen:
//   falsch       – zuletzt NICHT gewusst und wieder dran (Box 0)
//   wiederholen  – zuletzt gewusst und laut Plan wieder dran
//   neu          – noch nie beantwortet (zufällig gezogen)
// Jeder Topf bekommt seinen Anteil. Reicht ein Topf nicht, füllen die anderen auf
// (Reihenfolge: falsch, wiederholen, neu), danach die Fragen, die als nächstes
// dran wären – so gibt es immer eine volle Runde. Neue Fragen werden also nach
// einer Pause nicht mehr komplett von Wiederholungen verdrängt.
export function stelleRundeZusammen(fachId, fragen, fortschritt, anzahl, jetzt = Date.now()) {
  const falsch = [];
  const wiederholen = [];
  const neu = [];
  const spaeter = [];

  for (const frage of fragen) {
    const stand = fortschritt[schluessel(fachId, frage.id)];
    if (!stand) neu.push(frage);
    else if (stand.faellig > jetzt) spaeter.push({ frage, stand });
    else if (stand.box === 0) falsch.push({ frage, stand });
    else wiederholen.push({ frage, stand });
  }

  // Am längsten überfällige zuerst; bei den Wiederholungen niedrige Boxen (unsicherer) zuerst.
  falsch.sort((a, b) => a.stand.faellig - b.stand.faellig);
  wiederholen.sort((a, b) => a.stand.box - b.stand.box || a.stand.faellig - b.stand.faellig);
  spaeter.sort((a, b) => a.stand.faellig - b.stand.faellig);

  const toepfe = {
    falsch: falsch.map((x) => x.frage),
    wiederholen: wiederholen.map((x) => x.frage),
    neu: mische(neu),
  };

  const quote = {
    falsch: Math.round(anzahl * ANTEILE.falsch),
    wiederholen: Math.round(anzahl * ANTEILE.wiederholen),
  };
  quote.neu = anzahl - quote.falsch - quote.wiederholen;

  // 1. Jeder Topf bis zu seinem Anteil
  const auswahl = [];
  for (const name of ['falsch', 'wiederholen', 'neu']) {
    auswahl.push(...toepfe[name].splice(0, quote[name]));
  }
  // 2. Freie Plätze mit dem Rest auffüllen
  const rest = [...toepfe.falsch, ...toepfe.wiederholen, ...toepfe.neu, ...spaeter.map((x) => x.frage)];
  auswahl.push(...rest.slice(0, anzahl - auswahl.length));

  return mische(auswahl);
}

export function statistik(fachId, fragen, fortschritt, jetzt = Date.now()) {
  let neu = 0;
  let faellig = 0;
  for (const frage of fragen) {
    const stand = fortschritt[schluessel(fachId, frage.id)];
    if (!stand) neu++;
    else if (stand.faellig <= jetzt) faellig++;
  }
  return { gesamt: fragen.length, neu, faellig };
}

function mische(liste) {
  const kopie = [...liste];
  for (let i = kopie.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [kopie[i], kopie[j]] = [kopie[j], kopie[i]];
  }
  return kopie;
}
