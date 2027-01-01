import { sql, ensureSchema } from '@/lib/db';
import { ensureBaseSalariesSchema } from '@/lib/baseSalaries';
import { ensureClientsSchema } from '@/lib/clients';
import { normaliser } from '@/lib/postesBook';
import { TYPE_FICHE_COMMERCIALE } from '@/lib/documentsSalarie';
import { TYPES_DOCUMENTS_CLIENT, MOTIFS_SIGNALEMENT } from '@/lib/constantesClients';

export { TYPES_DOCUMENTS_CLIENT, MOTIFS_SIGNALEMENT };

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
  // Sites rattaches au compte : le client y voit le pointage horaire des
  // vacations declarees par les salaries (jamais les taux ni les montants).
  await sql`
    CREATE TABLE IF NOT EXISTS comptes_clients_sites (
      compte_id INTEGER NOT NULL REFERENCES comptes_clients(id) ON DELETE CASCADE,
      site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      PRIMARY KEY (compte_id, site_id)
    );
  `;
  // Signalements du client sur une vacation declaree (erreur, objection).
  // Remontes dans l'onglet Anomalies et en pastille dans l'onglet Vacations.
  await sql`
    CREATE TABLE IF NOT EXISTS signalements_clients (
      id SERIAL PRIMARY KEY,
      shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
      compte_id INTEGER REFERENCES comptes_clients(id) ON DELETE SET NULL,
      motif TEXT NOT NULL,
      message TEXT,
      statut TEXT NOT NULL DEFAULT 'ouvert',
      reponse TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      traite_le TIMESTAMPTZ
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_signalements_shift ON signalements_clients(shift_id);`;
  // Documents deposes par le responsable pour un compte client (contrat,
  // avenant, planning, fiche de poste, piece d'identite, facture...).
  await sql`
    CREATE TABLE IF NOT EXISTS comptes_clients_documents (
      id SERIAL PRIMARY KEY,
      compte_id INTEGER NOT NULL REFERENCES comptes_clients(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      nom TEXT,
      url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  pret = true;
}

// Signalements des vacations donnees (par shift_id), du plus recent au plus ancien.
export async function signalementsDesVacations(ids) {
  if (!ids.length) return new Map();
  const { rows } = await sql`
    SELECT id, shift_id, motif, message, statut, reponse,
           to_char(created_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI') AS le
    FROM signalements_clients WHERE shift_id = ANY(${ids}::int[]) ORDER BY id DESC;
  `;
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.shift_id)) m.set(r.shift_id, []);
    m.get(r.shift_id).push(r);
  }
  return m;
}

// Sites rattaches a un compte client.
export async function sitesDuCompte(compteId) {
  await ensureComptesClientsSchema();
  const { rows } = await sql`
    SELECT s.id, s.nom FROM comptes_clients_sites cs JOIN sites s ON s.id = cs.site_id
    WHERE cs.compte_id = ${compteId} ORDER BY lower(s.nom);
  `;
  return rows;
}

// Pointages (vacations declarees) du mois sur les sites du compte. Seules
// les informations horaires sont lues : aucun taux horaire ni montant.
export async function pointagesDuCompte(compteId, mois) {
  await ensureComptesClientsSchema();
  const { rows } = await sql`
    SELECT sh.id, to_char(sh.shift_date, 'YYYY-MM-DD') AS date, sh.heure_debut, sh.heure_fin, sh.pause_minutes,
           sh.duree_heures::float AS heures, sh.valide, sh.modifie_par_manager AS modifie,
           e.nom, e.prenom, s.id AS site_id, s.nom AS site, p.nom AS poste
    FROM shifts sh
    JOIN comptes_clients_sites cs ON cs.site_id = sh.site_id AND cs.compte_id = ${compteId}
    JOIN employees e ON e.id = sh.employee_id
    JOIN sites s ON s.id = sh.site_id
    JOIN postes p ON p.id = sh.poste_id
    WHERE to_char(sh.shift_date, 'YYYY-MM') = ${mois}
    ORDER BY sh.shift_date, sh.heure_debut, lower(e.nom);
  `;
  return rows;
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
