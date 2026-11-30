import { NextResponse } from 'next/server';
import { ensureSchema } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { ensureBaseSalariesSchema } from '@/lib/baseSalaries';
import { fusionnerComptes } from '@/lib/employes';

// POST { source_id } : fusionne le compte source_id dans ce compte (id).
// Utilise quand un salarie parti puis revenu s'est retrouve avec deux comptes.
export async function POST(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();
  await ensureBaseSalariesSchema();
  const { id } = await params;
  const { source_id } = await request.json();
  if (!source_id || Number(source_id) === Number(id)) {
    return NextResponse.json({ erreur: 'Choisissez deux comptes differents.' }, { status: 400 });
  }
  const res = await fusionnerComptes(Number(id), Number(source_id));
  if (res.erreur) return NextResponse.json(res, { status: 404 });
  return NextResponse.json(res);
}
