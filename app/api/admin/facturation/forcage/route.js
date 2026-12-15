import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureClientsSchema } from '@/lib/clients';

// PUT { mois, site_id, montant, libelle } : montant saisi a la main pour ce
// site et ce mois (remplace le calcul). montant vide/null => forcage retire.
export async function PUT(request) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureClientsSchema();
  const { mois, site_id, montant, libelle } = (await request.json()) || {};
  if (!/^\d{4}-\d{2}$/.test(mois || '') || !site_id) {
    return NextResponse.json({ erreur: 'Mois ou site invalide.' }, { status: 400 });
  }
  if (montant === null || montant === undefined || String(montant).trim() === '') {
    await sql`DELETE FROM forcage_facturation WHERE mois = ${mois} AND site_id = ${site_id};`;
    return NextResponse.json({ ok: true, retire: true });
  }
  const valeur = Number(String(montant).replace(',', '.'));
  if (!Number.isFinite(valeur) || valeur < 0) {
    return NextResponse.json({ erreur: 'Le montant doit etre un nombre positif.' }, { status: 400 });
  }
  const lib = libelle ? String(libelle).trim().slice(0, 200) : null;
  await sql`
    INSERT INTO forcage_facturation (mois, site_id, montant, libelle)
    VALUES (${mois}, ${site_id}, ${valeur}, ${lib})
    ON CONFLICT (mois, site_id) DO UPDATE SET montant = EXCLUDED.montant, libelle = EXCLUDED.libelle;
  `;
  return NextResponse.json({ ok: true });
}
