import { sql } from '@/lib/db';

// Sites et postes autorises pour un salarie. Regle : sans aucune
// affectation de sites (resp. de postes), le salarie a acces a tous les
// sites (resp. postes) actifs ; des qu'au moins un est coche, il n'a acces
// qu'a ceux-la.
export async function sitesAutorises(employeeId) {
  const { rows } = await sql`
    SELECT s.id, s.nom FROM sites s
    WHERE s.actif = true
      AND (
        NOT EXISTS (SELECT 1 FROM employee_sites es WHERE es.employee_id = ${employeeId})
        OR EXISTS (SELECT 1 FROM employee_sites es WHERE es.employee_id = ${employeeId} AND es.site_id = s.id)
      )
    ORDER BY s.nom;
  `;
  return rows;
}

export async function postesAutorises(employeeId) {
  const { rows } = await sql`
    SELECT p.id, p.nom, p.taux_horaire FROM postes p
    WHERE p.actif = true
      AND (
        NOT EXISTS (SELECT 1 FROM employee_postes ep WHERE ep.employee_id = ${employeeId})
        OR EXISTS (SELECT 1 FROM employee_postes ep WHERE ep.employee_id = ${employeeId} AND ep.poste_id = p.id)
      )
    ORDER BY p.nom;
  `;
  return rows;
}

// Remplace les affectations d'un salarie (listes vides = acces a tous).
export async function enregistrerAffectations(employeeId, siteIds, posteIds) {
  const sites = [...new Set((siteIds || []).map(Number).filter(Number.isFinite))];
  const postes = [...new Set((posteIds || []).map(Number).filter(Number.isFinite))];
  await sql`DELETE FROM employee_sites WHERE employee_id = ${employeeId};`;
  await sql`DELETE FROM employee_postes WHERE employee_id = ${employeeId};`;
  if (sites.length > 0) {
    await sql`
      INSERT INTO employee_sites (employee_id, site_id)
      SELECT ${employeeId}, s FROM unnest(${sites}::int[]) AS s
      WHERE EXISTS (SELECT 1 FROM sites WHERE id = s)
      ON CONFLICT DO NOTHING;
    `;
  }
  if (postes.length > 0) {
    await sql`
      INSERT INTO employee_postes (employee_id, poste_id)
      SELECT ${employeeId}, p FROM unnest(${postes}::int[]) AS p
      WHERE EXISTS (SELECT 1 FROM postes WHERE id = p)
      ON CONFLICT DO NOTHING;
    `;
  }
}
