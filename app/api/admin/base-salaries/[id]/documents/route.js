import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureBaseSalariesSchema } from '@/lib/baseSalaries';
import { TYPES_DOCUMENTS_SALARIE, visibleParSalarie } from '@/lib/documentsSalarie';

// GET : documents administratifs d'une fiche (plus recents d'abord).
export async function GET(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureBaseSalariesSchema();
  const { id } = await params;
  const { rows } = await sql`
    SELECT id, type, nom, url, periode, visible_salarie, created_at
    FROM base_salaries_documents WHERE fiche_id = ${id}
    ORDER BY coalesce(periode, to_char(created_at, 'YYYY-MM')) DESC, id DESC;
  `;
  return NextResponse.json({ documents: rows });
}

// POST { type, nom, url, periode? } : enregistre un document deja envoye
// sur Vercel Blob par le navigateur.
export async function POST(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureBaseSalariesSchema();
  const { id } = await params;
  const { type, nom, url, periode } = (await request.json()) || {};
  if (!TYPES_DOCUMENTS_SALARIE.includes(type) || !url) {
    return NextResponse.json({ erreur: 'Type et fichier obligatoires.' }, { status: 400 });
  }
  let cible;
  try {
    cible = new URL(url);
  } catch {
    return NextResponse.json({ erreur: 'URL invalide.' }, { status: 400 });
  }
  if (!cible.hostname.endsWith('.blob.vercel-storage.com') || !cible.pathname.startsWith('/base-salaries/')) {
    return NextResponse.json({ erreur: 'Fichier non autorise.' }, { status: 400 });
  }
  const { rows: fiche } = await sql`SELECT id FROM base_salaries WHERE id = ${id};`;
  if (fiche.length === 0) return NextResponse.json({ erreur: 'Fiche introuvable.' }, { status: 404 });
  const per = /^\d{4}-\d{2}$/.test(periode || '') ? periode : null;
  const { rows } = await sql`
    INSERT INTO base_salaries_documents (fiche_id, type, nom, url, periode, visible_salarie)
    VALUES (${id}, ${type}, ${nom ? String(nom).slice(0, 200) : null}, ${url}, ${per}, ${visibleParSalarie(type)})
    RETURNING id;
  `;
  return NextResponse.json({ id: rows[0].id });
}
