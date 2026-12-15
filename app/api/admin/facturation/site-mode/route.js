import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureClientsSchema } from '@/lib/clients';

const MODES = ['horaire', 'vacation', 'forfait'];

// PUT { site_id, mode: 'horaire' | 'vacation' | 'forfait', forfait_mensuel? }
// Mode de facturation d'un site (reglage permanent).
export async function PUT(request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureClientsSchema();
  const { site_id, mode, forfait_mensuel } = (await request.json()) || {};
  if (!site_id || !MODES.includes(mode)) {
    return NextResponse.json({ erreur: 'Mode de facturation invalide.' }, { status: 400 });
  }
  let forfait = null;
  if (mode === 'forfait' && forfait_mensuel !== '' && forfait_mensuel != null) {
    // Tolere "1 500", "1500,50", "1500 €"...
    forfait = Number(String(forfait_mensuel).replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.'));
    if (!Number.isFinite(forfait) || forfait < 0) {
      return NextResponse.json({ erreur: 'Le forfait doit etre un nombre positif.' }, { status: 400 });
    }
  }
  if (mode === 'forfait') {
    await sql`UPDATE sites SET mode_facturation = ${mode}, forfait_mensuel = ${forfait} WHERE id = ${site_id};`;
  } else {
    await sql`UPDATE sites SET mode_facturation = ${mode} WHERE id = ${site_id};`;
  }
  return NextResponse.json({ ok: true });
}
