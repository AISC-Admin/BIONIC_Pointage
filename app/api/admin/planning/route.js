import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { normaliserPause } from '@/lib/pause';

// GET /api/admin/planning?mois=YYYY-MM
// Liste tout le planning envoye pour ce mois, tous salaries confondus.
export async function GET(request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();

  const { searchParams } = new URL(request.url);
  const mois = searchParams.get('mois') || new Date().toISOString().slice(0, 7);

  const { rows } = await sql`
    SELECT p.id, p.employee_id, e.nom, e.prenom,
           to_char(p.planning_date, 'YYYY-MM-DD') AS planning_date,
           p.heure_debut, p.heure_fin, p.pause_minutes, p.note, p.type, p.shift_id,
           sh.heure_debut AS shift_heure_debut, sh.heure_fin AS shift_heure_fin,
           st.nom AS site, po.nom AS poste
    FROM planning_entries p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN shifts sh ON sh.id = p.shift_id
    LEFT JOIN sites st ON st.id = p.site_id
    LEFT JOIN postes po ON po.id = p.poste_id
    WHERE to_char(p.planning_date, 'YYYY-MM') = ${mois}
    ORDER BY e.nom, e.prenom, p.planning_date, p.heure_debut NULLS FIRST;
  `;
  return NextResponse.json({ mois, planning: rows });
}

// POST /api/admin/planning
// body: { employeeIds: [1,2,...], entries: [{ date, type, siteId, posteId, heureDebut, heureFin, note }, ...] }
// type : 'travail' (defaut : site + horaires obligatoires) ou 'repos' (jour
// de repos : seule la date compte). Les creneaux recurrents ("tous les
// lundis...") sont deplies en dates par le navigateur avant l'envoi.
// Cree une entree de planning pour CHAQUE salarie choisi x CHAQUE creneau
// saisi (produit croise) : pratique pour envoyer le meme planning de semaine
// a toute une equipe en une fois.
export async function POST(request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();

  const body = await request.json();
  const { employeeIds, entries } = body || {};

  if (!Array.isArray(employeeIds) || employeeIds.length === 0) {
    return NextResponse.json({ erreur: 'Choisissez au moins un salarie.' }, { status: 400 });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return NextResponse.json({ erreur: 'Ajoutez au moins un creneau au planning.' }, { status: 400 });
  }
  if (entries.length > 1000) {
    return NextResponse.json({ erreur: 'Trop de creneaux en un seul envoi (max 1000).' }, { status: 400 });
  }

  const lignes = [];
  for (const entree of entries) {
    const repos = entree.type === 'repos';
    const { date, siteId, posteId, heureDebut, heureFin, note } = entree;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
      return NextResponse.json({ erreur: 'Chaque creneau doit avoir une date.' }, { status: 400 });
    }
    if (!repos && (!siteId || !heureDebut || !heureFin)) {
      return NextResponse.json(
        { erreur: 'Chaque creneau doit avoir une date, un site, une heure de debut et de fin.' },
        { status: 400 }
      );
    }
    lignes.push({
      date,
      type: repos ? 'repos' : 'travail',
      siteId: repos ? null : Number(siteId),
      posteId: repos || !posteId ? null : Number(posteId),
      heureDebut: repos ? null : heureDebut,
      heureFin: repos ? null : heureFin,
      pause: repos ? 0 : normaliserPause(entree.pauseMinutes),
      note: note ? String(note).slice(0, 300) : null
    });
  }

  // Insertion groupee (une requete par salarie) : rapide meme pour un mois
  // entier de creneaux recurrents.
  let creees = 0;
  for (const employeeId of employeeIds) {
    const { rows } = await sql`
      INSERT INTO planning_entries (employee_id, planning_date, type, site_id, poste_id, heure_debut, heure_fin, pause_minutes, note)
      SELECT ${Number(employeeId)}, d::date, t, s, p, hd, hf, pm, n
      FROM unnest(
        ${lignes.map((l) => l.date)}::text[],
        ${lignes.map((l) => l.type)}::text[],
        ${lignes.map((l) => l.siteId)}::int[],
        ${lignes.map((l) => l.posteId)}::int[],
        ${lignes.map((l) => l.heureDebut)}::text[],
        ${lignes.map((l) => l.heureFin)}::text[],
        ${lignes.map((l) => l.pause)}::int[],
        ${lignes.map((l) => l.note)}::text[]
      ) AS x(d, t, s, p, hd, hf, pm, n)
      RETURNING id;
    `;
    creees += rows.length;
  }

  return NextResponse.json({ ok: true, creees });
}

// DELETE /api/admin/planning?employee_id=&mois=
// Efface d'un coup tout le planning d'un salarie pour un mois donne (pratique
// pour renvoyer une version corrigee sans supprimer creneau par creneau).
export async function DELETE(request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();

  const { searchParams } = new URL(request.url);
  const employeeId = searchParams.get('employee_id');
  const mois = searchParams.get('mois');
  if (!employeeId || !mois) {
    return NextResponse.json({ erreur: 'employee_id et mois sont requis.' }, { status: 400 });
  }

  await sql`
    DELETE FROM planning_entries
    WHERE employee_id = ${employeeId} AND to_char(planning_date, 'YYYY-MM') = ${mois};
  `;
  return NextResponse.json({ ok: true });
}
