import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureComptesClientsSchema, TYPES_DOCUMENTS_CLIENT } from '@/lib/comptesClients';

export const dynamic = 'force-dynamic';

// GET : documents deposes pour ce compte client.
export async function GET(request, { params }) {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const { id } = await params;
  const { rows } = await sql`
    SELECT id, type, nom, url, to_char(created_at, 'YYYY-MM-DD') AS created_at
    FROM comptes_clients_documents WHERE compte_id = ${id} ORDER BY created_at DESC, id DESC;
  `;
  return NextResponse.json({ documents: rows });
}

// POST { type, nom, url } : fichier deja envoye sur Vercel Blob (prive).
export async function POST(request, { params }) {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const { id } = await params;
  const { type, nom, url } = (await request.json().catch(() => null)) || {};
  if (!TYPES_DOCUMENTS_CLIENT.includes(type)) return NextResponse.json({ erreur: 'Type de document invalide.' }, { status: 400 });
  let cible;
  try {
    cible = new URL(url);
  } catch {
    return NextResponse.json({ erreur: 'URL invalide.' }, { status: 400 });
  }
  if (!cible.hostname.endsWith('.blob.vercel-storage.com') || !cible.pathname.startsWith('/clients/')) {
    return NextResponse.json({ erreur: 'Fichier non autorise.' }, { status: 400 });
  }
  const { rows: c } = await sql`SELECT id FROM comptes_clients WHERE id = ${id};`;
  if (c.length === 0) return NextResponse.json({ erreur: 'Compte introuvable.' }, { status: 404 });
  const { rows } = await sql`
    INSERT INTO comptes_clients_documents (compte_id, type, nom, url)
    VALUES (${id}, ${type}, ${nom ? String(nom).trim() : null}, ${url}) RETURNING id;
  `;
  return NextResponse.json({ id: rows[0].id });
}
