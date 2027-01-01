import { NextResponse } from 'next/server';
import { sql, ensureSchema, calculerDureeHeures } from '@/lib/db';
import { normaliserPause } from '@/lib/pause';
import { requireEmployeeSession } from '@/lib/auth';
import { postesAutorises } from '@/lib/affectations';

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

// POST /api/me/planning/[id]/valider
// body: { heure_debut, heure_fin, poste_id? }
// Le salarie confirme (ou corrige) les horaires d'un creneau de son planning
// effectivement travaille : une vacation est creee comme une saisie normale
// (meme calcul de duree, de taux et de montant), puis reste a valider par le
// responsable. Le creneau est relie a cette vacation pour eviter un double
// pointage.
export async function POST(request, { params }) {
  const session = await requireEmployeeSession();
  if (!session) return NextResponse.json({ erreur: 'Non connecte.' }, { status: 401 });
  await ensureSchema();
  const { id } = await params;
  const { heure_debut, heure_fin, poste_id, pause_minutes } = (await request.json()) || {};

  const { rows } = await sql`
    SELECT p.id, p.type, p.site_id, p.poste_id, to_char(p.planning_date, 'YYYY-MM-DD') AS planning_date,
           p.shift_id, p.pause_minutes, (p.planning_date <= CURRENT_DATE + 1) AS passe
    FROM planning_entries p
    WHERE p.id = ${id} AND p.employee_id = ${session.employeeId};
  `;
  const creneau = rows[0];
  if (!creneau) {
    return NextResponse.json({ erreur: 'Creneau introuvable.', code: 'planning_not_found' }, { status: 404 });
  }
  if (creneau.type === 'repos' || !creneau.site_id) {
    return NextResponse.json({ erreur: 'Un jour de repos ne se pointe pas.', code: 'rest_day' }, { status: 400 });
  }
  if (creneau.shift_id) {
    return NextResponse.json({ erreur: 'Ce creneau a deja ete pointe.', code: 'already_done' }, { status: 409 });
  }
  if (!creneau.passe) {
    return NextResponse.json(
      { erreur: 'Ce creneau est a venir : il pourra etre pointe une fois effectue.', code: 'future_shift' },
      { status: 400 }
    );
  }
  if (!HEURE.test(heure_debut || '') || !HEURE.test(heure_fin || '')) {
    return NextResponse.json(
      { erreur: 'Chaque vacation doit avoir un site, un poste, une heure de debut et de fin.', code: 'incomplete_entry' },
      { status: 400 }
    );
  }
  // Poste prevu par le responsable, sinon poste choisi par le salarie parmi
  // ceux qui lui sont affectes.
  if (!creneau.poste_id && poste_id) {
    const autorises = await postesAutorises(session.employeeId);
    if (!autorises.some((p) => p.id === Number(poste_id))) {
      return NextResponse.json({ erreur: "Ce poste ne vous est pas affecte.", code: 'poste_not_allowed' }, { status: 403 });
    }
  }
  const posteId = creneau.poste_id || (poste_id ? Number(poste_id) : null);
  if (!posteId) {
    return NextResponse.json(
      { erreur: 'Chaque vacation doit avoir un site, un poste, une heure de debut et de fin.', code: 'incomplete_entry' },
      { status: 400 }
    );
  }

  // Meme regle de taux que la saisie manuelle : taux personnel, sinon taux du poste.
  const { rows: emp } = await sql`SELECT taux_horaire FROM employees WHERE id = ${session.employeeId} LIMIT 1;`;
  const { rows: poste } = await sql`SELECT taux_horaire FROM postes WHERE id = ${posteId} LIMIT 1;`;
  if (poste.length === 0) {
    return NextResponse.json({ erreur: 'Poste invalide.', code: 'invalid_poste' }, { status: 400 });
  }
  const taux = emp[0]?.taux_horaire != null ? Number(emp[0].taux_horaire) : Number(poste[0].taux_horaire);
  // Pause confirmee par le salarie, sinon celle prevue au planning.
  const pause = normaliserPause(pause_minutes ?? creneau.pause_minutes);
  const duree = calculerDureeHeures(heure_debut, heure_fin, pause);
  const montant = Math.round(duree * taux * 100) / 100;

  const { rows: cree } = await sql`
    INSERT INTO shifts (employee_id, site_id, poste_id, shift_date, heure_debut, heure_fin, pause_minutes, duree_heures, taux_horaire, montant)
    VALUES (${session.employeeId}, ${creneau.site_id}, ${posteId}, ${creneau.planning_date}, ${heure_debut}, ${heure_fin},
            ${pause}, ${duree}, ${taux}, ${montant})
    RETURNING id;
  `;
  const shiftId = cree[0].id;
  // Liaison atomique : si un autre pointage est passe entre-temps, on annule.
  const { rows: lie } = await sql`
    UPDATE planning_entries SET shift_id = ${shiftId} WHERE id = ${id} AND shift_id IS NULL RETURNING id;
  `;
  if (lie.length === 0) {
    await sql`DELETE FROM shifts WHERE id = ${shiftId};`;
    return NextResponse.json({ erreur: 'Ce creneau a deja ete pointe.', code: 'already_done' }, { status: 409 });
  }
  return NextResponse.json({ ok: true, shift_id: shiftId, duree_heures: duree, montant });
}
