import { sql, ensureSchema } from '@/lib/db';
import { ensureBaseSalariesSchema } from '@/lib/baseSalaries';
import { ensureClientsSchema } from '@/lib/clients';
import { normaliser } from '@/lib/postesBook';
import { TYPE_FICHE_COMMERCIALE } from '@/lib/documentsSalarie';

// Comptes clients : un client se connecte (identifiant + code) et consulte
// les profils de la base salaries que le responsable lui a ouverts, soit
// profil par profil (comptes_clients_fiches), soit par metier
// (comptes_clients_metiers : tous les profils de ce poste).
let pret = false;

export async function ensureComptesClientsSchema() {
  if (pret) return;
  await ensureSchema();
  await ensureBaseSalariesSchema();
  await ensureClientsSchema();
  await sql`
    CREATE TABLE IF NOT EXISTS comptes_clients (
      id SERIAL PRIMARY KEY,
      identifiant TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      nom TEXT,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      actif BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_comptes_clients_identifiant ON comptes_clients(lower(identifiant));`;
  await sql`
    CREATE TABLE IF NOT EXISTS comptes_clients_fiches (
      compte_id INTEGER NOT NULL REFERENCES comptes_clients(id) ON DELETE CASCADE,
      fiche_id INTEGER NOT NULL REFERENCES base_salaries(id) ON DELETE CASCADE,
      PRIMARY KEY (compte_id, fiche_id)
    );
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS comptes_clients_metiers (
      compte_id INTEGER NOT NULL REFERENCES comptes_clients(id) ON DELETE CASCADE,
      metier TEXT NOT NULL,
      PRIMARY KEY (compte_id, metier)
    );
  `;
  pret = true;
}

// Profils de la base visibles par un compte client : fiches choisies une a
// une + toutes les fiches dont le poste correspond a un metier choisi
// (comparaison sans accents ni casse). Les postulants ne sont jamais montres.
export async function profilsVisibles(compteId) {
  await ensureComptesClientsSchema();
  const [{ rows: fiches }, { rows: choisis }, { rows: metiers }] = await Promise.all([
    sql`
      SELECT b.id, b.nom, b.prenom, to_char(b.date_naissance, 'YYYY-MM-DD') AS date_naissance, b.poste,
             (b.photo_url IS NOT NULL) AS a_photo,
             COALESCE((SELECT array_agg(p.id ORDER BY p.ordre, p.id) FROM base_salaries_photos p WHERE p.fiche_id = b.id), '{}') AS photos
      FROM base_salaries b
      WHERE b.statut <> 'postulant'
      ORDER BY lower(b.nom), lower(coalesce(b.prenom, ''));
    `,
    sql`SELECT fiche_id FROM comptes_clients_fiches WHERE compte_id = ${compteId};`,
    sql`SELECT metier FROM comptes_clients_metiers WHERE compte_id = ${compteId};`
  ]);
  const ids = new Set(choisis.map((x) => x.fiche_id));
  const postes = new Set(metiers.map((m) => normaliser(m.metier)));
  const visibles = fiches.filter((f) => ids.has(f.id) || (f.poste && postes.has(normaliser(f.poste))));
  if (visibles.length === 0) return [];
  const { rows: docs } = await sql`
    SELECT id, fiche_id, nom FROM base_salaries_documents
    WHERE type = ${TYPE_FICHE_COMMERCIALE} AND fiche_id = ANY(${visibles.map((f) => f.id)}::int[])
    ORDER BY id DESC;
  `;
  const docsParFiche = new Map();
  for (const d of docs) {
    if (!docsParFiche.has(d.fiche_id)) docsParFiche.set(d.fiche_id, []);
    docsParFiche.get(d.fiche_id).push({ id: d.id, nom: d.nom });
  }
  return visibles.map((f) => ({ ...f, fiches_commerciales: docsParFiche.get(f.id) || [] }));
}

// Vrai si la fiche est visible par ce compte client.
export async function ficheVisible(compteId, ficheId) {
  const profils = await profilsVisibles(compteId);
  return profils.some((p) => p.id === Number(ficheId));
}
