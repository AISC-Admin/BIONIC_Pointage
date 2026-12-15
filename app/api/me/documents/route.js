import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { requireEmployeeSession } from '@/lib/auth';
import { ensureBaseSalariesSchema } from '@/lib/baseSalaries';

// GET : documents administratifs visibles par le salarie connecte (fiches
// de paie, contrat, certificat...). Jamais la Fiche Presentation Commerciale.
export async function GET() {
  const session = await requireEmployeeSession();
  if (!session) return NextResponse.json({ erreur: 'Non connecte.' }, { status: 401 });
  await ensureSchema();
  await ensureBaseSalariesSchema();
  const { rows } = await sql`
    SELECT d.id, d.type, d.nom, d.periode, d.created_at
    FROM base_salaries_documents d
    JOIN base_salaries b ON b.id = d.fiche_id
    WHERE b.employee_id = ${session.employeeId} AND d.visible_salarie = true
    ORDER BY coalesce(d.periode, to_char(d.created_at, 'YYYY-MM')) DESC, d.id DESC;
  `;
  return NextResponse.json({ documents: rows });
}
