import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureComptesClientsSchema } from '@/lib/comptesClients';

// PATCH { statut: 'ouvert' | 'traite', reponse } : traitement d'un
// signalement client (la reponse est visible par le client).
export async function PATCH(request, { params }) {
  if (!(await requireAdminSession())) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureComptesClientsSchema();
  const { id } = await params;
  const body = (await request.json().catch(() => null)) || {};
  const statut = body.statut === 'traite' ? 'traite' : 'ouvert';
  const reponse = String(body.reponse || '').trim().slice(0, 2000) || null;
  const { rows } = await sql`
    UPDATE signalements_clients
    SET statut = ${statut}, reponse = ${reponse}, traite_le = ${statut === 'traite' ? new Date().toISOString() : null}
    WHERE id = ${id} RETURNING id;
  `;
  if (rows.length === 0) return NextResponse.json({ erreur: 'Signalement introuvable.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
