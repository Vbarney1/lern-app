// Anmeldung über Supabase Auth (REST, ohne Zusatzbibliothek).
//
// Die Sitzung (Tokens, Benutzer-ID, Rolle) liegt im localStorage. Man bleibt
// angemeldet; das kurzlebige Zugangstoken wird bei Bedarf automatisch erneuert.
// Offline funktioniert die App mit der gespeicherten Sitzung weiter – nur der
// Sync wartet, bis wieder Netz und ein gültiges Token da sind.
//
// Konten legt der Admin im Supabase-Dashboard an (Selbst-Registrierung ist aus).

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const SCHLUESSEL = 'lernapp.sitzung';
const basis = () => SUPABASE_URL.replace(/\/+$/, '');

export function sitzung() {
  try {
    return JSON.parse(localStorage.getItem(SCHLUESSEL));
  } catch {
    return null;
  }
}

function speichere(s) {
  localStorage.setItem(SCHLUESSEL, JSON.stringify(s));
}

export function istAngemeldet() {
  return Boolean(sitzung()?.refresh_token);
}

export function istAdmin() {
  return sitzung()?.rolle === 'admin';
}

function ausAntwort(daten, alt = {}) {
  return {
    access_token: daten.access_token,
    refresh_token: daten.refresh_token,
    expires_at: daten.expires_at ?? Math.floor(Date.now() / 1000) + (daten.expires_in ?? 3600),
    user_id: daten.user?.id ?? alt.user_id,
    email: daten.user?.email ?? alt.email,
    rolle: alt.rolle ?? 'nutzer',
  };
}

async function authAnfrage(pfad, body) {
  const antwort = await fetch(`${basis()}/auth/v1/${pfad}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const daten = await antwort.json().catch(() => ({}));
  return { ok: antwort.ok, status: antwort.status, daten };
}

export async function anmelden(email, passwort) {
  if (!navigator.onLine) throw new Error('Für die erste Anmeldung brauchst du Internet.');
  const { ok, status, daten } = await authAnfrage('token?grant_type=password', { email, password: passwort });
  if (!ok) {
    if (status === 400 || daten.error_code === 'invalid_credentials') throw new Error('E-Mail oder Passwort ist falsch.');
    throw new Error(daten.msg || daten.error_description || `Anmeldung fehlgeschlagen (${status}).`);
  }
  speichere(ausAntwort(daten));
  await aktualisiereRolle();
  return sitzung();
}

// Liefert ein gültiges Zugangstoken (erneuert es bei Bedarf) – oder null.
let laufendeErneuerung = null;
export async function gueltigesToken() {
  const s = sitzung();
  if (!s?.refresh_token) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  if (!navigator.onLine) return null;

  laufendeErneuerung ??= (async () => {
    const { ok, status, daten } = await authAnfrage('token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    if (ok) speichere(ausAntwort(daten, s));
    else if (status === 400 || status === 401) speichere({ ...s, refresh_token: null }); // Sitzung ungültig → neu anmelden
  })().catch(() => {}).finally(() => { laufendeErneuerung = null; });

  await laufendeErneuerung;
  const neu = sitzung();
  return neu?.refresh_token && neu.expires_at - 60 > Date.now() / 1000 ? neu.access_token : null;
}

// Kopfzeilen für Anfragen an die Datenbank (REST) als angemeldeter Benutzer.
export async function datenKopfzeilen() {
  const token = await gueltigesToken();
  if (!token) return null;
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

// Rolle (admin/nutzer) aus der Tabelle "profile" holen und merken.
export async function aktualisiereRolle() {
  const kopf = await datenKopfzeilen();
  const s = sitzung();
  if (!kopf || !s) return;
  try {
    const antwort = await fetch(`${basis()}/rest/v1/profile?select=rolle&user_id=eq.${s.user_id}`, { headers: kopf });
    if (!antwort.ok) return;
    const [zeile] = await antwort.json();
    speichere({ ...sitzung(), rolle: zeile?.rolle ?? 'nutzer' });
  } catch {
    // offline – alte Rolle behalten
  }
}

export async function abmelden() {
  const kopf = await datenKopfzeilen().catch(() => null);
  if (kopf) fetch(`${basis()}/auth/v1/logout`, { method: 'POST', headers: kopf }).catch(() => {});
  localStorage.removeItem(SCHLUESSEL);
}
