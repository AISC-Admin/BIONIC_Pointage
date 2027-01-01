import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireClientSession } from '@/lib/auth';
import { ensureComptesClientsSchema, MOTIFS_SIGNALEMENT } from '@/lib/comptesClients';

// POST { shift_id, motif, message } : le client signale une erreur ou une
// objection sur une vacation declaree dans l'un de ses sites rattaches.
export async function POST(request) {
  const session = await requireClientSession();
  if (!session) return NextResponse.json({ erreur: 'Non connecte.' }, { status: 401 });
  await ensureComptesClientsSchema();
  const body = (await request.json().catch(() => null)) || {};
  const shiftId = Number(body.shift_id) || 0;
  const motif = String(body.motif || '').trim();
  const message = String(body.message || '').trim().slice(0, 2000);
  if (!MOTIFS_SIGNALEMENT.includes(motif)) return NextResponse.json({ erreur: 'Motif invalide.' }, { status: 400 });
  if (motif === 'Autre' && !message) return NextResponse.json({ erreur: 'Decrivez le probleme.' }, { status: 400 });
  const { rows } = await sql`
    SELECT sh.id FROM shifts sh
    JOIN comptes_clients_sites cs ON cs.site_id = sh.site_id AND cs.compte_id = ${session.compteClientId}
    WHERE sh.id = ${shiftId};
  `;
  if (rows.length === 0) return NextResponse.json({ erreur: 'Vacation introuvable.' }, { status: 404 });
  const { rows: r } = await sql`
    INSERT INTO signalements_clients (shift_id, compte_id, motif, message)
    VALUES (${shiftId}, ${session.compteClientId}, ${motif}, ${message || null}) RETURNING id;
  `;
  return NextResponse.json({ id: r[0].id });
}
