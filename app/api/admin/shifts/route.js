import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureComptesClientsSchema } from '@/lib/comptesClients';

// GET /api/admin/shifts?mois=YYYY-MM&employee_id=&site_id=
export async function GET(request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();
  await ensureComptesClientsSchema();

  const { searchParams } = new URL(request.url);
  const mois = searchParams.get('mois') || new Date().toISOString().slice(0, 7);
  const employeeId = searchParams.get('employee_id');
  const siteId = searchParams.get('site_id');

  const { rows } = await sql`
    SELECT s.id, s.employee_id, e.nom, e.prenom, s.shift_date, to_char(s.shift_date, 'YYYY-MM-DD') AS date_iso,
           s.site_id, s.poste_id, s.heure_debut, s.heure_fin, s.pause_minutes,
           s.duree_heures, s.taux_horaire, s.taux_force, s.montant, s.valide, s.modifie_par_manager,
           st.nom AS site, po.nom AS poste,
           (SELECT COUNT(*)::int FROM signalements_clients sg WHERE sg.shift_id = s.id AND sg.statut = 'ouvert') AS alertes_client,
           (SELECT string_agg(sg.motif || coalesce(' : ' || sg.message, ''), ' | ' ORDER BY sg.id)
              FROM signalements_clients sg WHERE sg.shift_id = s.id AND sg.statut = 'ouvert') AS alertes_detail
    FROM shifts s
    JOIN employees e ON e.id = s.employee_id
    JOIN sites st ON st.id = s.site_id
    JOIN postes po ON po.id = s.poste_id
    WHERE to_char(s.shift_date, 'YYYY-MM') = ${mois}
      AND (${employeeId}::int IS NULL OR s.employee_id = ${employeeId}::int)
      AND (${siteId}::int IS NULL OR s.site_id = ${siteId}::int)
    ORDER BY s.shift_date DESC, e.nom, s.heure_debut;
  `;

  return NextResponse.json({ mois, vacations: rows });
}
