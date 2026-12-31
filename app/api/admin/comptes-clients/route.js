import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureComptesClientsSchema } from '@/lib/comptesClients';
import { POSTES_BOOK, normaliser } from '@/lib/postesBook';

export const dynamic = 'force-dynamic';

// GET : comptes clients (avec profils et metiers ouverts) + listes de choix.
export async function GET() {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const [{ rows: comptes }, { rows: fiches }, { rows: metiers }, { rows: profils }, { rows: postes }, { rows: clients }, { rows: liens }, { rows: sites }] =
    await Promise.all([
      sql`
        SELECT c.id, c.identifiant, c.nom, c.client_id, c.actif, c.created_at, cl.raison_sociale AS client
        FROM comptes_clients c LEFT JOIN clients cl ON cl.id = c.client_id
        ORDER BY lower(coalesce(c.nom, c.identifiant));
      `,
      sql`SELECT compte_id, fiche_id FROM comptes_clients_fiches;`,
      sql`SELECT compte_id, metier FROM comptes_clients_metiers;`,
      sql`
        SELECT id, nom, prenom, poste FROM base_salaries
        WHERE statut <> 'postulant' ORDER BY lower(nom), lower(coalesce(prenom, ''));
      `,
      sql`SELECT nom FROM postes ORDER BY nom;`,
      sql`SELECT id, raison_sociale FROM clients ORDER BY lower(raison_sociale);`,
      sql`SELECT compte_id, site_id FROM comptes_clients_sites;`,
      sql`SELECT id, nom, client_id, actif FROM sites ORDER BY lower(nom);`
    ]);
  // Liste des metiers proposes : postes de l'appli, postes "book" et postes
  // saisis dans les fiches, sans doublon (comparaison sans accents ni casse).
  const vus = new Map();
  for (const m of [...postes.map((p) => p.nom), ...POSTES_BOOK, ...profils.map((p) => p.poste)]) {
    if (m && !vus.has(normaliser(m))) vus.set(normaliser(m), m.trim());
  }
  return NextResponse.json({
    comptes: comptes.map((c) => ({
      ...c,
      fiches: fiches.filter((f) => f.compte_id === c.id).map((f) => f.fiche_id),
      metiers: metiers.filter((m) => m.compte_id === c.id).map((m) => m.metier),
      sites: liens.filter((l) => l.compte_id === c.id).map((l) => l.site_id)
    })),
    sites,
    profils,
    metiers: [...vus.values()].sort((a, b) => a.localeCompare(b, 'fr')),
    clients
  });
}

// POST : cree un compte client { identifiant, code, nom, client_id }.
export async function POST(request) {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const body = await request.json();
  const identifiant = String(body.identifiant || '').trim();
  const code = String(body.code || '').trim();
  if (!identifiant || code.length < 4) {
    return NextResponse.json({ erreur: 'Identifiant requis et code de 4 caracteres minimum.' }, { status: 400 });
  }
  const { rows: existe } = await sql`
    SELECT 1 FROM comptes_clients WHERE lower(identifiant) = lower(${identifiant})
    UNION ALL SELECT 1 FROM employees WHERE lower(nom) = lower(${identifiant}) LIMIT 1;
  `;
  if (existe.length > 0) {
    return NextResponse.json({ erreur: 'Cet identifiant est deja utilise (compte client ou nom de salarie).' }, { status: 400 });
  }
  const hash = await bcrypt.hash(code, 10);
  const { rows } = await sql`
    INSERT INTO comptes_clients (identifiant, code_hash, nom, client_id)
    VALUES (${identifiant}, ${hash}, ${String(body.nom || '').trim() || null}, ${Number(body.client_id) || null})
    RETURNING id;
  `;
  return NextResponse.json({ id: rows[0].id });
}
