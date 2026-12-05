import { sql } from '@/lib/db';
import { cleNom } from '@/lib/nomSalarie';

export { cleNom };

// Comptes existants portant le meme nom + prenom (salarie parti puis revenu).
export async function trouverHomonymes(nom, prenom, saufId = null) {
  const { rows } = await sql`SELECT id, nom, prenom, actif, created_at FROM employees ORDER BY created_at DESC, id DESC;`;
  const cle = cleNom(nom, prenom);
  return rows.filter((r) => r.id !== saufId && cleNom(r.nom, r.prenom) === cle);
}

// Fusionne le compte "sourceId" dans le compte "cibleId" : toutes les
// vacations, tout le planning et la fiche de la base salaries passent sur le
// compte cible, puis le compte source est supprime. Le compte cible garde son
// code de connexion ; les infos manquantes sont reprises du compte source.
// Les etapes sont idempotentes : relancer la fusion apres une coupure finit
// le travail sans rien dupliquer.
export async function fusionnerComptes(cibleId, sourceId) {
  const { rows } = await sql`
    SELECT id, actif, taux_horaire, carte_pro_numero,
           to_char(date_naissance, 'YYYY-MM-DD') AS date_naissance,
           to_char(date_entree, 'YYYY-MM-DD') AS date_entree,
           to_char(date_sortie, 'YYYY-MM-DD') AS date_sortie,
           to_char(carte_pro_expiration, 'YYYY-MM-DD') AS carte_pro_expiration,
           to_char(carte_pro_date_verification, 'YYYY-MM-DD') AS carte_pro_date_verification
    FROM employees WHERE id IN (${cibleId}, ${sourceId});
  `;
  const cible = rows.find((r) => r.id === Number(cibleId));
  const source = rows.find((r) => r.id === Number(sourceId));
  if (!cible || !source) return { erreur: 'Salarie introuvable.' };

  const { rows: nbV } = await sql`UPDATE shifts SET employee_id = ${cibleId} WHERE employee_id = ${sourceId} RETURNING id;`;
  const { rows: nbP } = await sql`
    UPDATE planning_entries SET employee_id = ${cibleId} WHERE employee_id = ${sourceId} RETURNING id;
  `;
  await sql`UPDATE base_salaries SET employee_id = ${cibleId}, updated_at = now() WHERE employee_id = ${sourceId};`;
  // Affectations (sites / postes) : si l'un des deux comptes a acces a tout
  // (aucune affectation), le compte garde a acces a tout ; sinon reunion.
  const { rows: aff } = await sql`
    SELECT
      (SELECT COUNT(*)::int FROM employee_sites WHERE employee_id = ${cibleId}) AS sc,
      (SELECT COUNT(*)::int FROM employee_sites WHERE employee_id = ${sourceId}) AS ss,
      (SELECT COUNT(*)::int FROM employee_postes WHERE employee_id = ${cibleId}) AS pc,
      (SELECT COUNT(*)::int FROM employee_postes WHERE employee_id = ${sourceId}) AS ps;
  `;
  if (aff[0].sc === 0 || aff[0].ss === 0) {
    await sql`DELETE FROM employee_sites WHERE employee_id = ${cibleId};`;
  } else {
    await sql`
      INSERT INTO employee_sites (employee_id, site_id)
      SELECT ${cibleId}, site_id FROM employee_sites WHERE employee_id = ${sourceId}
      ON CONFLICT DO NOTHING;
    `;
  }
  if (aff[0].pc === 0 || aff[0].ps === 0) {
    await sql`DELETE FROM employee_postes WHERE employee_id = ${cibleId};`;
  } else {
    await sql`
      INSERT INTO employee_postes (employee_id, poste_id)
      SELECT ${cibleId}, poste_id FROM employee_postes WHERE employee_id = ${sourceId}
      ON CONFLICT DO NOTHING;
    `;
  }

  await sql`
    UPDATE employees SET
      actif = ${cible.actif || source.actif},
      taux_horaire = coalesce(taux_horaire, ${source.taux_horaire}),
      date_naissance = coalesce(date_naissance, ${source.date_naissance}),
      date_entree = coalesce(date_entree, ${source.date_entree}),
      carte_pro_numero = coalesce(carte_pro_numero, ${source.carte_pro_numero}),
      carte_pro_expiration = coalesce(carte_pro_expiration, ${source.carte_pro_expiration}),
      carte_pro_date_verification = coalesce(carte_pro_date_verification, ${source.carte_pro_date_verification})
    WHERE id = ${cibleId};
  `;
  // Si le compte garde etait l'ancien compte (inactif) et que l'autre est le
  // compte en cours, on reprend les dates d'entree/sortie du passage actuel.
  if (!cible.actif && source.actif) {
    await sql`
      UPDATE employees SET date_entree = ${source.date_entree}, date_sortie = ${source.date_sortie} WHERE id = ${cibleId};
    `;
  }
  await sql`DELETE FROM employees WHERE id = ${sourceId};`;
  return { ok: true, vacations: nbV.length, planning: nbP.length };
}
