// Darstellung von Matrizen/Vektoren, Zahlen (deutsches Format) und Formeltext.

import { el } from './dom.js';

// 0.5 → "0,5"   -3 → "−3"
export function formatiereZahl(wert) {
  if (typeof wert !== 'number') return String(wert);
  const gerundet = Math.round(wert * 10000) / 10000;
  return String(gerundet).replace('.', ',').replace('-', '−');
}

// Tiefgestellte Indizes: In den Fragedateien schreibt man "ᵃT_b", "e_y" oder "T_neu" –
// angezeigt wird der Teil nach "_" tiefgestellt (ohne Unterstrich).
const INDEX = /_([A-Za-z0-9]+)/g;
function mitIndizes(text) {
  return String(text).split(INDEX).map((teil, i) => (i % 2 === 1 ? el('sub', {}, teil) : teil));
}

// Text mit kleinen Formeln: Ausdrücke wie "[1 0 0]ᵀ", "R(z, 90°)" oder "det(2·A)"
// werden nie mittendrin umgebrochen (sie rutschen als Ganzes in die nächste Zeile).
const FORMEL = /(\[[^\]\n]*\][ᵀ⁻¹]*|[A-Za-zᵃᵇ]+\([^()\n]{1,14}\)[ᵀ⁻¹]*)/g;
export function formelText(text) {
  return String(text).split(FORMEL).map((teil, i) =>
    (i % 2 === 1 ? el('span', { class: 'formel' }, mitIndizes(teil)) : mitIndizes(teil)));
}

// Name vor einer Matrix: "ᵃR_b =" (nicht umbrechen, Indizes tiefgestellt).
export function matrixName(name) {
  return el('span', { class: 'matrixblock__name' }, mitIndizes(name), ' =');
}

// Eine Matrix mit Klammern, optional mit Namen davor ("A =").
export function zeigeMatrix(werte, name) {
  const spalten = werte[0]?.length ?? 1;
  const raster = el('div', { class: 'matrix', style: `grid-template-columns: repeat(${spalten}, auto)` },
    werte.flat().map((w) => el('span', { class: 'matrix__wert' }, formatiereZahl(w))));
  return el('div', { class: 'matrixblock' }, name ? matrixName(name) : null, raster);
}

// Alle in einer Frage mitgegebenen Matrizen ("matrizen": [{ "name": "A", "werte": [[…]] }]).
export function zeigeGegebeneMatrizen(frage) {
  if (!Array.isArray(frage.matrizen) || !frage.matrizen.length) return null;
  return el('div', { class: 'gegeben' }, frage.matrizen.map((m) => zeigeMatrix(m.werte, m.name)));
}
