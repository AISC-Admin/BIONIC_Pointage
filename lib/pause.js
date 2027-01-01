// Pause non travaillee d'une vacation ou d'un creneau de planning (en
// minutes) : decomptee des heures payees au salarie ET des heures facturees.
// Utilisable cote navigateur et serveur.
export const OPTIONS_PAUSE = [0, 15, 30, 45, 60, 90, 120];

export function normaliserPause(v) {
  const n = Math.round(Number(v) || 0);
  return Math.min(Math.max(n, 0), 480);
}

// "30 min", "1 h", "1 h 30"
export function libellePause(minutes) {
  const m = normaliserPause(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}
