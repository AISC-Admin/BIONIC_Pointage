import { NextResponse } from 'next/server';
import { ensureSchema } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { enregistrerAffectations } from '@/lib/affectations';

// PUT { site_ids: [..], poste_ids: [..] } : sites et postes sur lesquels ce
// salarie peut pointer. Liste vide = acces a tous.
export async function PUT(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();
  const { id } = await params;
  const { site_ids, poste_ids } = (await request.json()) || {};
  await enregistrerAffectations(Number(id), site_ids, poste_ids);
  return NextResponse.json({ ok: true });
}
