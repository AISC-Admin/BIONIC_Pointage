import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { recalculerVacations } from '@/lib/remuneration';

// PUT { site_id, taux_horaire (null = retirer), recalculer_depuis? }
// Taux horaire du salarie sur un site (prime sur son taux personnel et sur
// le taux du poste). Si recalculer_depuis (YYYY-MM-DD) est fourni, les
// vacations deja enregistrees sur ce site depuis cette date sont reajustees.
export async function PUT(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();
  const { id } = await params;
  const { site_id, taux_horaire, recalculer_depuis } = (await request.json().catch(() => null)) || {};
  const siteId = Number(site_id) || 0;
  const { rows: site } = await sql`SELECT id FROM sites WHERE id = ${siteId};`;
  if (site.length === 0) return NextResponse.json({ erreur: 'Site introuvable.' }, { status: 400 });

  if (taux_horaire === null || taux_horaire === '' || taux_horaire === undefined) {
    await sql`DELETE FROM employee_taux_sites WHERE employee_id = ${id} AND site_id = ${siteId};`;
  } else {
    const taux = Number(String(taux_horaire).replace(',', '.'));
    if (!Number.isFinite(taux) || taux <= 0) {
      return NextResponse.json({ erreur: 'Le taux horaire doit etre un nombre positif.' }, { status: 400 });
    }
    await sql`
      INSERT INTO employee_taux_sites (employee_id, site_id, taux_horaire) VALUES (${id}, ${siteId}, ${taux})
      ON CONFLICT (employee_id, site_id) DO UPDATE SET taux_horaire = EXCLUDED.taux_horaire;
    `;
  }
  const reajustees = recalculer_depuis
    ? await recalculerVacations({ employeeId: Number(id), siteId, depuis: recalculer_depuis })
    : 0;
  return NextResponse.json({ ok: true, reajustees });
}
