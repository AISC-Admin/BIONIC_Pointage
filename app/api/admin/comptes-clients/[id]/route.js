import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { del } from '@vercel/blob';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureComptesClientsSchema } from '@/lib/comptesClients';

// PATCH : modifie un compte client. Champs optionnels : nom, client_id,
// actif, code (nouveau code), fiches (ids des profils ouverts), metiers,
// sites (sites rattaches : pointages visibles par le client).
export async function PATCH(request, { params }) {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const { id } = await params;
  const body = await request.json();
  const { rows } = await sql`SELECT id FROM comptes_clients WHERE id = ${id};`;
  if (rows.length === 0) return NextResponse.json({ erreur: 'Compte introuvable.' }, { status: 404 });

  if ('nom' in body) await sql`UPDATE comptes_clients SET nom = ${String(body.nom || '').trim() || null} WHERE id = ${id};`;
  if ('client_id' in body) await sql`UPDATE comptes_clients SET client_id = ${Number(body.client_id) || null} WHERE id = ${id};`;
  if ('actif' in body) await sql`UPDATE comptes_clients SET actif = ${!!body.actif} WHERE id = ${id};`;
  if ('code' in body) {
    const code = String(body.code || '').trim();
    if (code.length < 4) return NextResponse.json({ erreur: 'Le code doit faire 4 caracteres minimum.' }, { status: 400 });
    await sql`UPDATE comptes_clients SET code_hash = ${await bcrypt.hash(code, 10)} WHERE id = ${id};`;
  }
  if (Array.isArray(body.fiches)) {
    const ids = [...new Set(body.fiches.map(Number).filter((x) => x > 0))];
    await sql`DELETE FROM comptes_clients_fiches WHERE compte_id = ${id};`;
    if (ids.length > 0) {
      await sql`
        INSERT INTO comptes_clients_fiches (compte_id, fiche_id)
        SELECT ${id}, b.id FROM base_salaries b WHERE b.id = ANY(${ids}::int[]);
      `;
    }
  }
  if (Array.isArray(body.sites)) {
    const ids = [...new Set(body.sites.map(Number).filter((x) => x > 0))];
    await sql`DELETE FROM comptes_clients_sites WHERE compte_id = ${id};`;
    if (ids.length > 0) {
      await sql`
        INSERT INTO comptes_clients_sites (compte_id, site_id)
        SELECT ${id}, s.id FROM sites s WHERE s.id = ANY(${ids}::int[]);
      `;
    }
  }
  if (Array.isArray(body.metiers)) {
    const metiers = [...new Set(body.metiers.map((m) => String(m || '').trim()).filter(Boolean))];
    await sql`DELETE FROM comptes_clients_metiers WHERE compte_id = ${id};`;
    for (const m of metiers) {
      await sql`INSERT INTO comptes_clients_metiers (compte_id, metier) VALUES (${id}, ${m});`;
    }
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request, { params }) {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const { id } = await params;
  const { rows: docs } = await sql`SELECT url FROM comptes_clients_documents WHERE compte_id = ${id};`;
  await sql`DELETE FROM comptes_clients WHERE id = ${id};`;
  for (const d of docs) {
    try {
      await del(d.url);
    } catch (e) {
      console.error('Suppression Blob impossible :', e);
    }
  }
  return NextResponse.json({ ok: true });
}
