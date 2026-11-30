// Cle de comparaison d'un salarie : nom + prenom sans accents, casse ni
// espaces superflus ("Élodie  MARTIN" == "elodie martin"). Sans dependance
// serveur : utilisable aussi dans le navigateur.
export function cleNom(nom, prenom) {
  const n = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[\s-]+/g, ' ')
      .trim();
  return `${n(nom)}|${n(prenom)}`;
}
