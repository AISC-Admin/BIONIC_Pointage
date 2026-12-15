import { get } from '@vercel/blob';
import { sql, ensureSchema } from '@/lib/db';
import { requireEmployeeSession } from '@/lib/auth';
import { ensureBaseSalariesSchema } from '@/lib/baseSalaries';

// GET : ouvre un document du salarie connecte (verifie qu'il lui appartient
// et qu'il lui est visible), relu depuis le stockage prive.
export async function GET(request, { params }) {
  const session = await requireEmployeeSession();
  if (!session) return new Response('Non connecte.', { status: 401 });
  await ensureSchema();
  await ensureBaseSalariesSchema();
  const { docId } = await params;
  const { rows } = await sql`
    SELECT d.url, d.nom
    FROM base_salaries_documents d
    JOIN base_salaries b ON b.id = d.fiche_id
    WHERE d.id = ${docId} AND b.employee_id = ${session.employeeId} AND d.visible_salarie = true;
  `;
  if (rows.length === 0) return new Response('Document introuvable.', { status: 404 });
  const resultat = await get(rows[0].url, { access: 'private' });
  if (!resultat || resultat.statusCode !== 200) return new Response('Document introuvable.', { status: 404 });
  const nom = (rows[0].nom || 'document').replace(/["\r\n]/g, '');
  return new Response(resultat.stream, {
    headers: {
      'Content-Type': resultat.blob.contentType || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${encodeURIComponent(nom)}"`,
      'Cache-Control': 'private, max-age=600'
    }
  });
}
