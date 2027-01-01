import { get } from '@vercel/blob';
import { sql } from '@/lib/db';
import { requireClientSession } from '@/lib/auth';
import { ficheVisible, ensureComptesClientsSchema } from '@/lib/comptesClients';
import { TYPE_FICHE_COMMERCIALE } from '@/lib/documentsSalarie';

export const dynamic = 'force-dynamic';

// GET ?type=photo&fiche=ID | ?type=book&id=PHOTO_ID | ?type=doc&id=DOC_ID
// Relit un fichier prive (photo, book photo ou Fiche Presentation
// Commerciale) apres avoir verifie que le profil est ouvert a ce compte.
// Aucun autre fichier de la base (CV, documents administratifs) n'est servi.
export async function GET(request) {
  const session = await requireClientSession();
  if (!session) return new Response('Non connecte.', { status: 401 });
  await ensureComptesClientsSchema();
  const q = new URL(request.url).searchParams;
  const type = q.get('type');
  let ligne = null;
  if (type === 'photo') {
    const { rows } = await sql`SELECT id AS fiche_id, photo_url AS url, 'photo' AS nom FROM base_salaries WHERE id = ${Number(q.get('fiche')) || 0};`;
    ligne = rows[0];
  } else if (type === 'book') {
    const { rows } = await sql`SELECT fiche_id, url, nom FROM base_salaries_photos WHERE id = ${Number(q.get('id')) || 0};`;
    ligne = rows[0];
  } else if (type === 'doc') {
    const { rows } = await sql`
      SELECT fiche_id, url, nom FROM base_salaries_documents
      WHERE id = ${Number(q.get('id')) || 0} AND type = ${TYPE_FICHE_COMMERCIALE};
    `;
    ligne = rows[0];
  }
  if (type === 'compte') {
    // Document depose par le responsable pour CE compte client.
    const { rows } = await sql`
      SELECT url, nom FROM comptes_clients_documents
      WHERE id = ${Number(q.get('id')) || 0} AND compte_id = ${session.compteClientId};
    `;
    ligne = rows[0] ? { ...rows[0], compte: true } : null;
  }
  if (!ligne || !ligne.url) return new Response('Fichier introuvable.', { status: 404 });
  if (!ligne.compte && !(await ficheVisible(session.compteClientId, ligne.fiche_id))) {
    return new Response('Acces refuse.', { status: 403 });
  }
  const resultat = await get(ligne.url, { access: 'private' });
  if (!resultat || resultat.statusCode !== 200) return new Response('Fichier introuvable.', { status: 404 });
  const nom = String(ligne.nom || 'fichier').replace(/["\r\n]/g, '');
  return new Response(resultat.stream, {
    headers: {
      'Content-Type': resultat.blob.contentType || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${encodeURIComponent(nom)}"`,
      'Cache-Control': 'private, max-age=600'
    }
  });
}
