// Creneaux de planning recurrents : toutes les dates d'une periode qui
// tombent sur les jours de la semaine choisis. Sans dependance serveur
// (utilise dans le navigateur pour construire l'envoi).
// joursSemaine : 1 = lundi ... 7 = dimanche (norme ISO).
export const JOURS_SEMAINE = [
  { n: 1, court: 'Lun' },
  { n: 2, court: 'Mar' },
  { n: 3, court: 'Mer' },
  { n: 4, court: 'Jeu' },
  { n: 5, court: 'Ven' },
  { n: 6, court: 'Sam' },
  { n: 7, court: 'Dim' }
];

export const MAX_JOURS_PERIODE = 366;

export function datesRecurrentes(du, au, joursSemaine) {
  if (!du || !au || !joursSemaine?.length) return [];
  const debut = new Date(`${du}T00:00:00Z`);
  const fin = new Date(`${au}T00:00:00Z`);
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime()) || fin < debut) return [];
  const jours = new Set(joursSemaine.map(Number));
  const dates = [];
  for (let d = new Date(debut), i = 0; d <= fin && i <= MAX_JOURS_PERIODE; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const iso = ((d.getUTCDay() + 6) % 7) + 1; // getUTCDay : 0 = dimanche
    if (jours.has(iso)) dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

// Premier et dernier jour d'un mois "YYYY-MM".
export function bornesMois(mois) {
  const [a, m] = mois.split('-').map(Number);
  const dernier = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { du: `${mois}-01`, au: `${mois}-${String(dernier).padStart(2, '0')}` };
}
