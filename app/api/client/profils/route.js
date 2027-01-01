import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireClientSession } from '@/lib/auth';
import { ensureComptesClientsSchema, profilsVisibles, sitesDuCompte } from '@/lib/comptesClients';

export const dynamic = 'force-dynamic';

// GET : profils ouverts a ce compte client. Seules les informations de
// presentation sont renvoyees (photo, nom, prenom, date de naissance,
// poste, book photos, fiches de presentation commerciale).
export async function GET() {
  const session = await requireClientSession();
  if (!session) return NextResponse.json({ erreur: 'Non connecte.' }, { status: 401 });
  await ensureComptesClientsSchema();
  const { rows } = await sql`SELECT id, nom, identifiant FROM comptes_clients WHERE id = ${session.compteClientId} AND actif = true;`;
  if (rows.length === 0) return NextResponse.json({ erreur: 'Compte desactive.' }, { status: 401 });
  const profils = await profilsVisibles(session.compteClientId);
  const sites = await sitesDuCompte(session.compteClientId);
  const { rows: documents } = await sql`
    SELECT id, type, nom, to_char(created_at, 'YYYY-MM-DD') AS created_at
    FROM comptes_clients_documents WHERE compte_id = ${session.compteClientId} ORDER BY created_at DESC, id DESC;
  `;
  return NextResponse.json({
    compte: { nom: rows[0].nom || rows[0].identifiant },
    sites,
    documents,
    profils: profils.map((p) => ({
      id: p.id,
      nom: p.nom,
      prenom: p.prenom,
      date_naissance: p.date_naissance,
      poste: p.poste,
      a_photo: p.a_photo,
      photos: p.photos || [],
      fiches_commerciales: p.fiches_commerciales
    }))
  });
}
