// Fragetyp "mehrfach" (Multiple Choice, mehrere richtige Antworten möglich).
//
// JSON:
//   { "id": "sw-001", "typ": "mehrfach",
//     "frage": "Welche …?",
//     "optionen": ["A", "B", "C", "D"],
//     "richtig": [0, 2],          ← Indizes aller richtigen Optionen
//     "erklaerung": "…" }         ← optional
// Richtig ist die Antwort nur, wenn genau die richtigen Optionen angekreuzt sind.
// Die Optionen werden bei jeder Anzeige neu gemischt.

import { el } from '../dom.js';
import { zeigeGegebeneMatrizen, formelText } from '../matrixanzeige.js';
import { zeigeAufloesung, mische } from './gemeinsam.js';

export default {
  typ: 'mehrfach',

  istGueltig(f) {
    return typeof f.frage === 'string'
      && Array.isArray(f.optionen) && f.optionen.length >= 2
      && Array.isArray(f.richtig) && f.richtig.length >= 1
      && new Set(f.richtig).size === f.richtig.length
      && f.richtig.every((i) => Number.isInteger(i) && i >= 0 && i < f.optionen.length);
  },

  zeige(frage, container, beiAntwort) {
    const gewaehlt = new Set();
    const knoepfe = new Map();
    for (const i of mische(frage.optionen.map((_, i) => i))) {
      knoepfe.set(i, el('button', { class: 'option option--mehrfach', type: 'button', 'aria-pressed': 'false', onclick: () => schalteUm(i) },
        el('span', {}, formelText(frage.optionen[i]))));
    }
    const pruefen = el('button', { class: 'knopf', type: 'button', disabled: true, onclick: pruefe }, 'Prüfen');
    const bedienung = el('div', { class: 'knopfspalte' }, pruefen);

    container.append(
      el('div', { class: 'aufgabe' },
        el('p', { class: 'aufgabe__text' }, formelText(frage.frage)),
        el('p', { class: 'aufgabe__zusatz' }, 'Mehrere Antworten können richtig sein.'),
        zeigeGegebeneMatrizen(frage)),
      el('div', { class: 'optionen' }, [...knoepfe.values()]),
      bedienung,
    );

    function schalteUm(i) {
      if (gewaehlt.has(i)) gewaehlt.delete(i);
      else gewaehlt.add(i);
      knoepfe.get(i).setAttribute('aria-pressed', String(gewaehlt.has(i)));
      pruefen.disabled = gewaehlt.size === 0;
    }

    function pruefe() {
      const loesung = new Set(frage.richtig);
      const richtig = loesung.size === gewaehlt.size && frage.richtig.every((i) => gewaehlt.has(i));
      for (const [i, knopf] of knoepfe) {
        knopf.disabled = true;
        if (loesung.has(i)) knopf.classList.add('option--richtig');
        else if (gewaehlt.has(i)) knopf.classList.add('option--falsch');
      }
      bedienung.remove();
      zeigeAufloesung(container, { richtig, erklaerung: frage.erklaerung, nachschlagen: frage._nachschlagen },
        () => beiAntwort({ richtig, details: { gewaehlt: [...gewaehlt].map((i) => frage.optionen[i]) } }));
    }
  },
};
