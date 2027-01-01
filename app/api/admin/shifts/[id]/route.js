import { NextResponse } from 'next/server';
import { sql, ensureSchema, calculerDureeHeures } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { normaliserPause } from '@/lib/pause';
import { tauxApplicable } from '@/lib/remuneration';

const HEURE_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// PATCH /api/admin/shifts/[id]
// Deux usages distincts, selon le corps envoye :
//  - { valide: true|false }               -> bascule le statut de validation.
//  - { heure_debut, heure_fin, shift_date, site_id, poste_id } -> le
//    responsable corrige la vacation declaree par le salarie (horaires,
//    date, site, poste ; chaque champ est optionnel). La duree et le
//    montant sont recalcules : au taux deja fige sur la vacation, sauf si
//    le poste change (taux personnel du salarie s'il existe, sinon taux du
//    nouveau poste). La vacation est marquee "modifiee par le responsable" :
//    ce statut est visible aussi bien ici que sur la page du salarie.
export async function PATCH(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();
  const { id } = await params;
  const body = await request.json();

  const champsVacation = ['heure_debut', 'heure_fin', 'shift_date', 'site_id', 'poste_id', 'pause_minutes', 'taux_horaire'];
  if (champsVacation.some((c) => body[c] !== undefined)) {
    const { rows } = await sql`
      SELECT employee_id, heure_debut, heure_fin, to_char(shift_date, 'YYYY-MM-DD') AS shift_date,
             site_id, poste_id, taux_horaire, pause_minutes, taux_force
      FROM shifts WHERE id = ${id} LIMIT 1;
    `;
    if (rows.length === 0) {
      return NextResponse.json({ erreur: 'Vacation introuvable.' }, { status: 404 });
    }
    const existant = rows[0];
    const heureDebut = body.heure_debut || existant.heure_debut;
    const heureFin = body.heure_fin || existant.heure_fin;
    if (!HEURE_RE.test(heureDebut) || !HEURE_RE.test(heureFin)) {
      return NextResponse.json({ erreur: 'Heures invalides (format HH:MM attendu).' }, { status: 400 });
    }

    const date = body.shift_date || existant.shift_date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date + 'T00:00:00Z').getTime())) {
      return NextResponse.json({ erreur: 'Date invalide.' }, { status: 400 });
    }
    const siteId = body.site_id ? Number(body.site_id) : existant.site_id;
    const posteId = body.poste_id ? Number(body.poste_id) : existant.poste_id;
    const { rows: siteRows } = await sql`SELECT id FROM sites WHERE id = ${siteId};`;
    if (siteRows.length === 0) return NextResponse.json({ erreur: 'Site introuvable.' }, { status: 400 });
    const { rows: posteRows } = await sql`SELECT taux_horaire FROM postes WHERE id = ${posteId};`;
    if (posteRows.length === 0) return NextResponse.json({ erreur: 'Poste introuvable.' }, { status: 400 });

    // Taux de la vacation :
    //  - taux_horaire fourni (nombre)  -> taux saisi a la main (taux_force) ;
    //  - taux_horaire null / ''        -> retour au taux automatique ;
    //  - non fourni                    -> taux fige conserve, recalcule si le
    //    poste ou le site change (sauf taux saisi a la main).
    let taux = Number(existant.taux_horaire);
    let tauxForce = existant.taux_force;
    if (body.taux_horaire !== undefined && body.taux_horaire !== null && body.taux_horaire !== '') {
      taux = Number(String(body.taux_horaire).replace(',', '.'));
      if (!Number.isFinite(taux) || taux < 0) {
        return NextResponse.json({ erreur: 'Le taux horaire doit etre un nombre positif.' }, { status: 400 });
      }
      taux = Math.round(taux * 100) / 100;
      tauxForce = true;
    } else if (body.taux_horaire !== undefined) {
      tauxForce = false;
      taux = (await tauxApplicable(existant.employee_id, siteId, posteId)) ?? Number(posteRows[0].taux_horaire);
    } else if (!tauxForce && (posteId !== existant.poste_id || siteId !== existant.site_id)) {
      taux = (await tauxApplicable(existant.employee_id, siteId, posteId)) ?? Number(posteRows[0].taux_horaire);
    }

    const pause = body.pause_minutes !== undefined ? normaliserPause(body.pause_minutes) : Number(existant.pause_minutes) || 0;
    const dureeHeures = calculerDureeHeures(heureDebut, heureFin, pause);
    const montant = Math.round(dureeHeures * taux * 100) / 100;

    await sql`
      UPDATE shifts
      SET heure_debut = ${heureDebut},
          heure_fin = ${heureFin},
          shift_date = ${date},
          site_id = ${siteId},
          poste_id = ${posteId},
          pause_minutes = ${pause},
          taux_horaire = ${taux},
          taux_force = ${tauxForce},
          duree_heures = ${dureeHeures},
          montant = ${montant},
          modifie_par_manager = true,
          modifie_le = now()
      WHERE id = ${id};
    `;
    return NextResponse.json({ ok: true });
  }

  if (body.valide !== undefined) {
    await sql`UPDATE shifts SET valide = ${body.valide} WHERE id = ${id};`;
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ erreur: 'Aucune modification fournie.' }, { status: 400 });
}

export async function DELETE(request, { params }) {
  const session = await requireAdminSession();
  if (!session) return NextResponse.json({ erreur: 'Acces refuse.' }, { status: 403 });
  await ensureSchema();
  const { id } = await params;
  await sql`DELETE FROM shifts WHERE id = ${id};`;
  return NextResponse.json({ ok: true });
}
