import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { sitesAutorises, postesAutorises } from '@/lib/affectations';

// Liste des sites et des postes actifs, utilisee par le formulaire de
// pointage cote salarie et par les ecrans admin. Pour un salarie, seuls les
// sites et postes qui lui sont affectes sont renvoyes (tous s'il n'a aucune
// affectation).
export async function GET() {
  const session = await getSession();
  if (!session || (session.role !== 'admin' && session.role !== 'employee')) {
    return NextResponse.json({ erreur: 'Non connecte.' }, { status: 401 });
  }
  await ensureSchema();

  if (session.role === 'employee') {
    const [sites, postes] = await Promise.all([sitesAutorises(session.employeeId), postesAutorises(session.employeeId)]);
    return NextResponse.json({ sites, postes });
  }

  const [sites, postes] = await Promise.all([
    sql`SELECT id, nom FROM sites WHERE actif = true ORDER BY nom;`,
    sql`SELECT id, nom, taux_horaire FROM postes WHERE actif = true ORDER BY nom;`
  ]);

  return NextResponse.json({ sites: sites.rows, postes: postes.rows });
}
