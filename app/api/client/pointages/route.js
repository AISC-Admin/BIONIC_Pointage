import { NextResponse } from 'next/server';
import { requireClientSession } from '@/lib/auth';
import { sitesDuCompte, pointagesDuCompte, signalementsDesVacations, MOTIFS_SIGNALEMENT } from '@/lib/comptesClients';

export const dynamic = 'force-dynamic';

// GET ?mois=YYYY-MM : pointage horaire des vacations declarees sur les sites
// rattaches a ce compte client. Ni taux horaire ni montant ne sont renvoyes.
export async function GET(request) {
  const session = await requireClientSession();
  if (!session) return NextResponse.json({ erreur: 'Non connecte.' }, { status: 401 });
  let mois = new URL(request.url).searchParams.get('mois') || '';
  if (!/^\d{4}-\d{2}$/.test(mois)) mois = new Date().toISOString().slice(0, 7);
  const sites = await sitesDuCompte(session.compteClientId);
  const brutes = sites.length ? await pointagesDuCompte(session.compteClientId, mois) : [];
  const sig = await signalementsDesVacations(brutes.map((v) => v.id));
  const vacations = brutes.map((v) => ({ ...v, signalements: sig.get(v.id) || [] }));
  return NextResponse.json({ mois, sites, vacations, motifs: MOTIFS_SIGNALEMENT });
}
