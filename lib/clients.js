import { sql, ensureSchema } from '@/lib/db';

// "Base clients facturation" : fiches clients (coordonnees, contacts,
// infos de facturation), rattachement des sites a un client (un client peut
// avoir plusieurs sites, un site appartient a un seul client), grille des
// taux horaires de FACTURATION par site et par poste (distincts des taux de
// paie des salaries), et documents contractuels (RIB, KBIS, contrat...)
// stockes en prive sur Vercel Blob (seule l'URL est gardee ici).
let pret = false;

export async function ensureClientsSchema() {
  if (pret) return;
  await ensureSchema();
  await sql`
    CREATE TABLE IF NOT EXISTS clients (
      id SERIAL PRIMARY KEY,
      raison_sociale TEXT NOT NULL,
      forme_juridique TEXT,
      siret TEXT,
      tva_intra TEXT,
      adresse TEXT,
      code_postal TEXT,
      ville TEXT,
      pays TEXT,
      contact_nom TEXT,
      contact_fonction TEXT,
      contact_email TEXT,
      contact_telephone TEXT,
      email_facturation TEXT,
      conditions_paiement TEXT,
      notes TEXT,
      actif BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  await sql`ALTER TABLE sites ADD COLUMN IF NOT EXISTS client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL;`;
  await sql`
    CREATE TABLE IF NOT EXISTS tarifs_facturation (
      id SERIAL PRIMARY KEY,
      site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      poste_id INTEGER NOT NULL REFERENCES postes(id) ON DELETE CASCADE,
      taux NUMERIC(10,2) NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (site_id, poste_id)
    );
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS client_documents (
      id SERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      nom TEXT,
      url TEXT NOT NULL,
      date_expiration DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_client_documents_client ON client_documents(client_id);`;

  // Societes emettrices des factures (BIONIC Stratom LLC, SovereignMan...).
  // La premiere par ordre est la societe par defaut.
  await sql`
    CREATE TABLE IF NOT EXISTS societes_facturation (
      id SERIAL PRIMARY KEY,
      nom TEXT NOT NULL UNIQUE,
      ordre INTEGER NOT NULL DEFAULT 0,
      actif BOOLEAN NOT NULL DEFAULT true
    );
  `;
  await sql`
    INSERT INTO societes_facturation (nom, ordre) VALUES ('BIONIC Stratom LLC', 1), ('SovereignMan', 2)
    ON CONFLICT (nom) DO NOTHING;
  `;
  // Societe qui facture par defaut ce client (sinon : la societe par defaut).
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS societe_id INTEGER REFERENCES societes_facturation(id) ON DELETE SET NULL;`;
  // Repartition des heures d'une prestation (mois + site + poste) entre les
  // societes emettrices. Les heures non reparties vont a la societe par
  // defaut du client (ou a la societe par defaut globale).
  await sql`
    CREATE TABLE IF NOT EXISTS repartition_facturation (
      mois TEXT NOT NULL,
      site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      poste_id INTEGER NOT NULL REFERENCES postes(id) ON DELETE CASCADE,
      societe_id INTEGER NOT NULL REFERENCES societes_facturation(id) ON DELETE CASCADE,
      heures NUMERIC(8,2) NOT NULL,
      PRIMARY KEY (mois, site_id, poste_id, societe_id)
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_sites_client ON sites(client_id);`;

  // Devis emis aux clients. statut : en_cours | valide | refuse. Un devis
  // valide est inscrit dans la facturation du mois "mois_facturation".
  // lignes : [{ designation, quantite, prix_unitaire }] (montant_ht = somme).
  await sql`
    CREATE TABLE IF NOT EXISTS devis (
      id SERIAL PRIMARY KEY,
      numero TEXT NOT NULL,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
      societe_id INTEGER REFERENCES societes_facturation(id) ON DELETE SET NULL,
      objet TEXT,
      date_emission DATE,
      date_validite DATE,
      lignes JSONB NOT NULL DEFAULT '[]'::jsonb,
      montant_ht NUMERIC(12,2) NOT NULL DEFAULT 0,
      tva_taux NUMERIC(5,2) NOT NULL DEFAULT 20,
      statut TEXT NOT NULL DEFAULT 'en_cours',
      date_statut TIMESTAMPTZ,
      mois_facturation TEXT,
      pdf_url TEXT,
      pdf_nom TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_devis_client ON devis(client_id);`;

  // Facturation speciale d'un site :
  //  - mode_facturation 'horaire' (defaut) : heures x tarif horaire de la grille ;
  //  - 'vacation' : nombre de vacations x tarif de la grille (prix par vacation) ;
  //  - 'forfait' : montant fixe mensuel (forfait_mensuel), meme sans vacation.
  await sql`ALTER TABLE sites ADD COLUMN IF NOT EXISTS mode_facturation TEXT NOT NULL DEFAULT 'horaire';`;
  await sql`ALTER TABLE sites ADD COLUMN IF NOT EXISTS forfait_mensuel NUMERIC(12,2);`;
  // Montant saisi a la main pour un site et un mois : remplace le calcul.
  await sql`
    CREATE TABLE IF NOT EXISTS forcage_facturation (
      mois TEXT NOT NULL,
      site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      montant NUMERIC(12,2) NOT NULL,
      libelle TEXT,
      PRIMARY KEY (mois, site_id)
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_devis_mois ON devis(mois_facturation) WHERE statut = 'valide';`;
  pret = true;
}

export const TYPES_DOCUMENTS = [
  'RIB',
  'KBIS',
  "Certificat d'enregistrement",
  'Contrat',
  'Avenant',
  'Attestation URSSAF',
  'Attestation d\'assurance',
  'Bon de commande',
  'Autre'
];

export function nettoyerClient(data) {
  const txt = (v) => {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s === '' ? null : s;
  };
  return {
    raison_sociale: txt(data.raison_sociale),
    forme_juridique: txt(data.forme_juridique),
    siret: txt(data.siret),
    tva_intra: txt(data.tva_intra),
    adresse: txt(data.adresse),
    code_postal: txt(data.code_postal),
    ville: txt(data.ville),
    pays: txt(data.pays),
    contact_nom: txt(data.contact_nom),
    contact_fonction: txt(data.contact_fonction),
    contact_email: txt(data.contact_email),
    contact_telephone: txt(data.contact_telephone),
    email_facturation: txt(data.email_facturation),
    conditions_paiement: txt(data.conditions_paiement),
    notes: txt(data.notes),
    actif: data.actif === undefined ? true : !!data.actif,
    societe_id: data.societe_id === '' || data.societe_id == null ? null : Number(data.societe_id)
  };
}

// Listing de facturation d'un mois (YYYY-MM) : uniquement les vacations
// VALIDEES par le manager, regroupees par site puis par poste, avec le taux
// de facturation de la grille (null si non renseigne).
export async function calculerFacturation(mois) {
  await ensureClientsSchema();
  const { rows } = await sql`
    SELECT st.id AS site_id, st.nom AS site, c.id AS client_id, c.raison_sociale AS client,
           c.societe_id AS client_societe_id, st.mode_facturation, st.forfait_mensuel::float AS forfait_mensuel,
           po.id AS poste_id, po.nom AS poste,
           SUM(s.duree_heures)::float AS heures,
           COUNT(*)::int AS nb_vacations,
           tf.taux::float AS tarif
    FROM shifts s
    JOIN sites st ON st.id = s.site_id
    JOIN postes po ON po.id = s.poste_id
    LEFT JOIN clients c ON c.id = st.client_id
    LEFT JOIN tarifs_facturation tf ON tf.site_id = s.site_id AND tf.poste_id = s.poste_id
    WHERE s.valide = true AND to_char(s.shift_date, 'YYYY-MM') = ${mois}
    GROUP BY st.id, st.nom, st.mode_facturation, st.forfait_mensuel, c.id, c.raison_sociale, c.societe_id, po.id, po.nom, tf.taux
    ORDER BY lower(coalesce(c.raison_sociale, 'zzz')), lower(st.nom), lower(po.nom);
  `;
  // Vacations du mois pas encore validees (detail affiche dans l'alerte).
  const { rows: attenteListe } = await sql`
    SELECT s.id, to_char(s.shift_date, 'YYYY-MM-DD') AS date, s.heure_debut, s.heure_fin,
           s.duree_heures::float AS heures, e.nom, e.prenom, st.nom AS site, po.nom AS poste
    FROM shifts s
    JOIN employees e ON e.id = s.employee_id
    JOIN sites st ON st.id = s.site_id
    JOIN postes po ON po.id = s.poste_id
    WHERE s.valide = false AND to_char(s.shift_date, 'YYYY-MM') = ${mois}
    ORDER BY s.shift_date, e.nom, s.heure_debut;
  `;
  const attente = [
    {
      nb: attenteListe.length,
      heures: Math.round(attenteListe.reduce((a, x) => a + x.heures, 0) * 100) / 100,
      liste: attenteListe
    }
  ];
  // Sites au forfait (factures meme sans vacation) et montants forces du mois.
  const { rows: sitesSpeciaux } = await sql`
    SELECT st.id AS site_id, st.nom AS site, st.mode_facturation, st.forfait_mensuel::float AS forfait_mensuel,
           c.id AS client_id, c.raison_sociale AS client, c.societe_id AS client_societe_id,
           f.montant::float AS force_montant, f.libelle AS force_libelle
    FROM sites st
    LEFT JOIN clients c ON c.id = st.client_id
    LEFT JOIN forcage_facturation f ON f.site_id = st.id AND f.mois = ${mois}
    WHERE (st.mode_facturation = 'forfait' AND st.actif = true) OR f.site_id IS NOT NULL;
  `;
  const speciaux = new Map(sitesSpeciaux.map((x) => [x.site_id, x]));
  const { rows: forcages } = await sql`
    SELECT site_id, montant::float AS montant, libelle FROM forcage_facturation WHERE mois = ${mois};
  `;
  const forcageParSite = new Map(forcages.map((f) => [f.site_id, f]));

  const { rows: societes } = await sql`
    SELECT id, nom, actif FROM societes_facturation ORDER BY ordre, id;
  `;
  const { rows: reps } = await sql`
    SELECT site_id, poste_id, societe_id, heures::float AS heures
    FROM repartition_facturation WHERE mois = ${mois};
  `;
  const repParLigne = new Map();
  for (const r of reps) {
    const cle = `${r.site_id}_${r.poste_id}`;
    if (!repParLigne.has(cle)) repParLigne.set(cle, new Map());
    repParLigne.get(cle).set(r.societe_id, r.heures);
  }
  const defautGlobal = (societes.find((x) => x.actif) || societes[0])?.id ?? null;
  const arrondi = (v) => Math.round(v * 100) / 100;
  const totauxSocietes = new Map(societes.map((x) => [x.id, { societe_id: x.id, societe: x.nom, heures: 0, montant: 0 }]));

  const sitesMap = new Map();
  const nouveauSite = (r) => ({
    site_id: r.site_id,
    site: r.site,
    client_id: r.client_id,
    client: r.client,
    mode: r.mode_facturation || 'horaire',
    forfait_mensuel: r.forfait_mensuel ?? null,
    societe_defaut_id: r.client_societe_id ?? defautGlobal,
    force: null,
    lignes: [],
    heures: 0,
    montant: 0,
    tarifsManquants: 0
  });
  for (const r of rows) {
    if (!sitesMap.has(r.site_id)) sitesMap.set(r.site_id, nouveauSite(r));
    const site = sitesMap.get(r.site_id);
    const heures = Math.round(r.heures * 100) / 100;
    const forfaitOuForce = site.mode === 'forfait' || forcageParSite.has(r.site_id);
    // Montant de la ligne : heures x tarif (horaire) ou vacations x tarif (a la
    // vacation). Au forfait / montant force, les lignes sont informatives.
    let montant = null;
    if (!forfaitOuForce && r.tarif !== null) {
      montant = arrondi(site.mode === 'vacation' ? r.nb_vacations * r.tarif : heures * r.tarif);
    }
    // Repartition entre societes : heures saisies + reste a la societe par defaut.
    const defaut = site.societe_defaut_id;
    const saisies = repParLigne.get(`${r.site_id}_${r.poste_id}`) || new Map();
    const totalSaisi = [...saisies.values()].reduce((a, h) => a + h, 0);
    const reste = arrondi(heures - totalSaisi);
    const parSociete = new Map(saisies);
    if (reste > 0 && defaut !== null) parSociete.set(defaut, arrondi((parSociete.get(defaut) || 0) + reste));
    const repartition = [...parSociete.entries()]
      .filter(([, h]) => h > 0)
      .map(([societe_id, h]) => {
        // Part du montant au prorata des heures de la ligne.
        const m = montant !== null && heures > 0 ? arrondi((montant * h) / heures) : null;
        const t = totauxSocietes.get(societe_id);
        if (t) {
          t.heures += h;
          if (m !== null) t.montant += m;
        }
        return { societe_id, societe: t?.societe || '?', heures: arrondi(h), montant: m };
      });
    site.lignes.push({
      poste_id: r.poste_id,
      poste: r.poste,
      heures,
      nb_vacations: r.nb_vacations,
      tarif: forfaitOuForce ? null : r.tarif,
      unite: site.mode === 'vacation' ? 'vacation' : 'h',
      montant,
      inclus: forfaitOuForce,
      repartition,
      repartie: saisies.size > 0,
      societe_defaut_id: defaut,
      ecart: reste < 0 ? -reste : 0
    });
    site.heures += heures;
    if (montant !== null) site.montant += montant;
    else if (!forfaitOuForce) site.tarifsManquants += 1;
  }

  // Forfaits mensuels et montants forces : une ligne de montant pour le site,
  // repartie entre societes au prorata des heures (societe par defaut sinon).
  for (const sp of speciaux.values()) {
    if (!sitesMap.has(sp.site_id)) sitesMap.set(sp.site_id, nouveauSite(sp));
    const site = sitesMap.get(sp.site_id);
    const force = forcageParSite.get(sp.site_id);
    let montant = null;
    let libelle;
    if (force) {
      montant = force.montant;
      libelle = force.libelle || 'Montant saisi manuellement';
      site.force = { montant: force.montant, libelle: force.libelle || '' };
    } else {
      montant = site.forfait_mensuel;
      libelle = 'Forfait mensuel';
    }
    if (montant === null) {
      site.tarifsManquants += 1;
    }
    const heuresParSociete = new Map();
    for (const l of site.lignes) for (const r of l.repartition) heuresParSociete.set(r.societe_id, (heuresParSociete.get(r.societe_id) || 0) + r.heures);
    const totalH = [...heuresParSociete.values()].reduce((a, h) => a + h, 0);
    if (totalH === 0 && site.societe_defaut_id !== null) heuresParSociete.set(site.societe_defaut_id, 1);
    const totalBase = [...heuresParSociete.values()].reduce((a, h) => a + h, 0);
    const repartition = [...heuresParSociete.entries()].map(([societe_id, h]) => {
      const m = montant !== null ? arrondi((montant * h) / totalBase) : null;
      const t = totauxSocietes.get(societe_id);
      if (t && m !== null) t.montant += m;
      return { societe_id, societe: t?.societe || '?', heures: 0, montant: m };
    });
    site.lignes.push({
      poste_id: null,
      poste: libelle,
      heures: 0,
      nb_vacations: null,
      tarif: null,
      montant,
      synthese: true,
      repartition,
      repartie: false,
      ecart: 0
    });
    if (montant !== null) site.montant += montant;
  }

  const sites = [...sitesMap.values()]
    .map((s) => ({
      ...s,
      heures: Math.round(s.heures * 100) / 100,
      montant: Math.round(s.montant * 100) / 100
    }))
    .sort(
      (a, b) =>
        String(a.client || '~').localeCompare(String(b.client || '~'), 'fr', { sensitivity: 'base' }) ||
        a.site.localeCompare(b.site, 'fr', { sensitivity: 'base' })
    );

  // Devis valides a facturer ce mois-ci (montant forfaitaire HT).
  const { rows: devisRows } = await sql`
    SELECT d.id, d.numero, d.objet, d.montant_ht::float AS montant_ht, d.tva_taux::float AS tva_taux,
           d.pdf_url, d.pdf_nom, d.societe_id, c.id AS client_id, c.raison_sociale AS client,
           c.societe_id AS client_societe_id, st.nom AS site
    FROM devis d
    JOIN clients c ON c.id = d.client_id
    LEFT JOIN sites st ON st.id = d.site_id
    WHERE d.statut = 'valide' AND d.mois_facturation = ${mois}
    ORDER BY lower(c.raison_sociale), d.numero;
  `;
  const devis = devisRows.map((d) => {
    const societe_id = d.societe_id ?? d.client_societe_id ?? defautGlobal;
    const t = totauxSocietes.get(societe_id);
    if (t) t.montant += d.montant_ht;
    return { ...d, societe_id, societe: t?.societe || '' };
  });
  const montantVacations = arrondi(sites.reduce((a, s) => a + s.montant, 0));
  const montantDevis = arrondi(devis.reduce((a, d) => a + d.montant_ht, 0));

  return {
    mois,
    sites,
    devis,
    total: {
      heures: Math.round(sites.reduce((a, s) => a + s.heures, 0) * 100) / 100,
      montant: arrondi(montantVacations + montantDevis),
      montantVacations,
      montantDevis,
      tarifsManquants: sites.reduce((a, s) => a + s.tarifsManquants, 0),
      sitesSansClient: sites.filter((s) => !s.client_id).length,
      ecarts: sites.reduce((a, s) => a + s.lignes.filter((l) => l.ecart > 0).length, 0)
    },
    societes,
    parSociete: [...totauxSocietes.values()]
      .filter((t) => t.heures > 0 || t.montant > 0)
      .map((t) => ({ ...t, heures: arrondi(t.heures), montant: arrondi(t.montant) })),
    enAttente: attente[0]
  };
}
