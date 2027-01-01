import { sql } from '@/lib/db';

// Remuneration d'une vacation : taux horaire applique, par ordre de priorite
//   1. taux du salarie sur ce site (employee_taux_sites),
//   2. taux personnel du salarie (employees.taux_horaire),
//   3. taux du poste (postes.taux_horaire).
// Quand l'un de ces taux est corrige, recalculerVacations() reajuste le taux
// et le montant des vacations deja enregistrees (a partir d'une date), sauf
// celles dont le responsable a fixe le taux a la main (taux_force).

export async function tauxApplicable(employeeId, siteId, posteId) {
  const { rows } = await sql`
    SELECT COALESCE(
      (SELECT taux_horaire FROM employee_taux_sites WHERE employee_id = ${employeeId} AND site_id = ${siteId}),
      (SELECT taux_horaire FROM employees WHERE id = ${employeeId}),
      (SELECT taux_horaire FROM postes WHERE id = ${posteId})
    )::float AS taux;
  `;
  return rows[0]?.taux ?? null;
}

// Reajuste les vacations (filtrees par salarie / site / poste) datees du
// `depuis` (YYYY-MM-DD) inclus. Renvoie le nombre de vacations modifiees.
export async function recalculerVacations({ employeeId = null, siteId = null, posteId = null, depuis }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(depuis || '')) return 0;
  const { rows } = await sql`
    UPDATE shifts s
    SET taux_horaire = t.taux,
        montant = round(s.duree_heures * t.taux, 2)
    FROM (
      SELECT s2.id, COALESCE(ets.taux_horaire, e.taux_horaire, p.taux_horaire) AS taux
      FROM shifts s2
      JOIN employees e ON e.id = s2.employee_id
      JOIN postes p ON p.id = s2.poste_id
      LEFT JOIN employee_taux_sites ets ON ets.employee_id = s2.employee_id AND ets.site_id = s2.site_id
      WHERE s2.shift_date >= ${depuis}::date
        AND NOT s2.taux_force
        AND (${employeeId}::int IS NULL OR s2.employee_id = ${employeeId}::int)
        AND (${siteId}::int IS NULL OR s2.site_id = ${siteId}::int)
        AND (${posteId}::int IS NULL OR s2.poste_id = ${posteId}::int)
    ) t
    WHERE s.id = t.id AND t.taux IS NOT NULL
      AND (s.taux_horaire IS DISTINCT FROM t.taux OR s.montant IS DISTINCT FROM round(s.duree_heures * t.taux, 2))
    RETURNING s.id;
  `;
  return rows.length;
}
