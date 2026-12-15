'use client';

import { Fragment, useEffect, useState, useCallback } from 'react';
import Devis from './Devis';

// Onglet "Facturation" : listing mensuel a facturer, par site (un client
// peut avoir plusieurs sites, chacun facture separement). Seules les
// vacations VALIDEES par le manager sont prises en compte. Pour chaque
// prestation (site + poste) : heures, tarif HT, montant, et repartition des
// heures entre les societes emettrices (BIONIC Stratom LLC, SovereignMan...).

function formatEuros(v) {
  if (v === null || v === undefined) return '';
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(v);
}

function formatHeures(h) {
  return `${Number(h || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`;
}

// Couleurs des badges par societe (dans l'ordre de la liste).
const COULEURS = [
  { bg: 'rgba(91, 152, 214, 0.14)', fg: '#3a6fa8' },
  { bg: 'rgba(201, 138, 44, 0.14)', fg: '#9a6514' },
  { bg: 'rgba(47, 158, 110, 0.14)', fg: '#23794f' },
  { bg: 'rgba(140, 90, 200, 0.14)', fg: '#6b3fa6' }
];

export default function Facturation({ mois, libelleMois }) {
  const [data, setData] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState(null);
  const [edition, setEdition] = useState(null); // `${site_id}_${poste_id}`
  const [saisie, setSaisie] = useState({});
  const [nouvelleSociete, setNouvelleSociete] = useState('');
  const [voirAttente, setVoirAttente] = useState(false);
  // Montant saisi a la main pour un site ce mois-ci : { site_id, montant, libelle }
  const [forcage, setForcage] = useState(null);
  const [forfaitSaisi, setForfaitSaisi] = useState({});

  const charger = useCallback(async () => {
    setChargement(true);
    const res = await fetch(`/api/admin/facturation?mois=${mois}`);
    if (res.ok) {
      setData(await res.json());
      setErreur(null);
    } else {
      setErreur('Impossible de charger la facturation.');
    }
    setChargement(false);
  }, [mois]);

  useEffect(() => {
    setEdition(null);
    charger();
  }, [charger]);

  const societes = data?.societes || [];
  const couleur = (id) => COULEURS[Math.max(0, societes.findIndex((x) => x.id === id)) % COULEURS.length];

  async function saisirTarif(site, ligne, valeur) {
    if (String(valeur).trim() === '') return;
    const res = await fetch('/api/admin/clients/tarifs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site_id: site.site_id, poste_id: ligne.poste_id, taux: valeur })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setErreur(d.erreur || 'Tarif non enregistre.');
      return;
    }
    charger();
  }

  function ouvrirRepartition(site, ligne) {
    const cle = `${site.site_id}_${ligne.poste_id}`;
    if (edition === cle) {
      setEdition(null);
      return;
    }
    const actuel = Object.fromEntries(ligne.repartition.map((r) => [r.societe_id, String(r.heures)]));
    setSaisie(Object.fromEntries(societes.filter((x) => x.actif || actuel[x.id]).map((x) => [x.id, actuel[x.id] || ''])));
    setEdition(cle);
  }

  // Quand on modifie une societe et qu'il n'y en a que deux, l'autre recoit
  // automatiquement le reste des heures.
  function majSaisie(ligne, societeId, valeur) {
    setSaisie((s) => {
      const suivant = { ...s, [societeId]: valeur };
      const ids = Object.keys(suivant);
      if (ids.length === 2) {
        const autre = ids.find((id) => String(id) !== String(societeId));
        const n = Number(String(valeur).replace(',', '.'));
        if (valeur !== '' && Number.isFinite(n) && n <= ligne.heures) {
          suivant[autre] = String(Math.round((ligne.heures - n) * 100) / 100);
        }
      }
      return suivant;
    });
  }

  async function enregistrerRepartition(site, ligne, reinitialiser = false) {
    const res = await fetch('/api/admin/facturation/repartition', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mois, site_id: site.site_id, poste_id: ligne.poste_id, heures: reinitialiser ? {} : saisie })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setErreur(d.erreur || 'Repartition non enregistree.');
      return;
    }
    setErreur(null);
    setEdition(null);
    charger();
  }

  // Forfait mensuel du site, saisi directement dans la facturation : reglage
  // permanent du site (le meme que dans Base clients), repris chaque mois.
  async function enregistrerForfait(siteId) {
    const valeur = forfaitSaisi[siteId];
    if (valeur === undefined || String(valeur).trim() === '') return;
    const res = await fetch('/api/admin/facturation/site-mode', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site_id: siteId, mode: 'forfait', forfait_mensuel: valeur })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setErreur(d.erreur || 'Forfait non enregistre.');
      return;
    }
    setErreur(null);
    setForfaitSaisi((f) => {
      const n = { ...f };
      delete n[siteId];
      return n;
    });
    charger();
  }

  // Valide une vacation en attente directement depuis la facturation.
  async function validerVacation(id) {
    const res = await fetch(`/api/admin/shifts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ valide: true })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setErreur(d.erreur || 'Validation impossible.');
      return;
    }
    charger();
  }

  async function enregistrerForcage(e, retirer = false) {
    e?.preventDefault?.();
    const res = await fetch('/api/admin/facturation/forcage', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mois,
        site_id: forcage.site_id,
        montant: retirer ? null : forcage.montant,
        libelle: forcage.libelle
      })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setErreur(d.erreur || 'Montant non enregistre.');
      return;
    }
    setForcage(null);
    charger();
  }

  async function ajouterSociete(e) {
    e.preventDefault();
    const res = await fetch('/api/admin/facturation/societes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom: nouvelleSociete })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErreur(d.erreur || 'Societe non ajoutee.');
      return;
    }
    setNouvelleSociete('');
    charger();
  }

  const libelle = libelleMois ? libelleMois(mois) : mois;

  return (
    <>
    <div className="card">
      <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>
          Facturation clients · {libelle}
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => (window.location.href = `/api/admin/facturation/export?mois=${mois}`)}>
          Exporter pour la compta (Excel)
        </button>
      </div>

      {erreur && <div className="alert alert-error">{erreur}</div>}

      {chargement && !data ? (
        <div className="muted small">Chargement...</div>
      ) : !data ? null : (
        <>
          <div className="stat-grid" style={{ marginBottom: 16 }}>
            <div className="stat">
              <div className="stat-label">Heures validees a facturer</div>
              <div className="stat-value">{formatHeures(data.total.heures)}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Montant HT a facturer</div>
              <div className="stat-value accent">{formatEuros(data.total.montant)}</div>
              {data.total.montantDevis > 0 && (
                <div className="muted small">dont devis valides : {formatEuros(data.total.montantDevis)}</div>
              )}
            </div>
            <div className="stat">
              <div className="stat-label">Sites factures</div>
              <div className="stat-value">{data.sites.length}</div>
            </div>
          </div>

          {data.parSociete?.length > 0 && (
            <div className="stat-grid" style={{ marginBottom: 16 }}>
              {data.parSociete.map((t) => (
                <div className="stat" key={t.societe_id} style={{ borderLeft: `4px solid ${couleur(t.societe_id).fg}` }}>
                  <div className="stat-label">Facture par {t.societe}</div>
                  <div className="stat-value" style={{ color: couleur(t.societe_id).fg }}>
                    {formatEuros(t.montant)}
                  </div>
                  <div className="muted small">{formatHeures(t.heures)}</div>
                </div>
              ))}
            </div>
          )}

          {data.enAttente?.nb > 0 && (
            <div className="alert" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}>
              <div className="flex-between" style={{ flexWrap: 'wrap' }}>
                <span>
                  {data.enAttente.nb} vacation(s) ({formatHeures(data.enAttente.heures)}) de ce mois ne sont pas encore validees : elles
                  ne sont pas comptees ici tant que le manager ne les a pas validees.
                </span>
                <button className="btn btn-secondary btn-sm" onClick={() => setVoirAttente((v) => !v)}>
                  {voirAttente ? 'Masquer le detail' : 'Voir le detail'}
                </button>
              </div>
              {voirAttente && (
                <div className="table-wrap" style={{ marginTop: 10, background: 'var(--surface)' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Salarie</th>
                        <th>Site</th>
                        <th>Poste</th>
                        <th>Horaire</th>
                        <th style={{ textAlign: 'right' }}>Heures</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.enAttente.liste || []).map((v) => (
                        <tr key={v.id} style={{ color: 'var(--text)' }}>
                          <td>{v.date.split('-').reverse().join('/')}</td>
                          <td style={{ fontWeight: 600 }}>{v.prenom ? `${v.prenom} ${v.nom}` : v.nom}</td>
                          <td>{v.site}</td>
                          <td>{v.poste}</td>
                          <td>
                            {v.heure_debut}&ndash;{v.heure_fin}
                          </td>
                          <td style={{ textAlign: 'right' }}>{formatHeures(v.heures)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button className="btn btn-primary btn-sm" onClick={() => validerVacation(v.id)}>
                              Valider
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {data.total.tarifsManquants > 0 && (
            <div className="alert alert-error">
              {data.total.tarifsManquants} ligne(s) sans tarif de facturation : le montant total est incomplet. Saisissez le tarif
              (ou le forfait mensuel) ci-dessous ou dans l&apos;onglet Clients.
            </div>
          )}
          {data.total.sitesSansClient > 0 && (
            <div className="alert alert-error">
              {data.total.sitesSansClient} site(s) avec des heures ne sont rattaches a aucun client (onglet Clients).
            </div>
          )}
          {data.total.ecarts > 0 && (
            <div className="alert alert-error">
              {data.total.ecarts} prestation(s) ont plus d&apos;heures reparties que d&apos;heures validees (vacation invalidee
              entre-temps ?) : corrigez leur repartition.
            </div>
          )}

          {data.devis?.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <div className="flex-between" style={{ marginBottom: 6 }}>
                <span style={{ fontWeight: 700 }}>Devis valides a facturer</span>
                <span style={{ fontWeight: 700 }}>{formatEuros(data.total.montantDevis)} HT</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>N°</th>
                      <th>Client</th>
                      <th>Site</th>
                      <th>Objet</th>
                      <th style={{ textAlign: 'right' }}>Montant HT</th>
                      <th>Societe emettrice</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.devis.map((d) => (
                      <tr key={d.id}>
                        <td style={{ fontWeight: 600 }}>
                          {d.pdf_url ? (
                            <a href={`/api/admin/base-salaries/fichier?url=${encodeURIComponent(d.pdf_url)}`} target="_blank" rel="noreferrer">
                              {d.numero}
                            </a>
                          ) : (
                            d.numero
                          )}
                        </td>
                        <td>{d.client}</td>
                        <td>{d.site || <span className="muted">-</span>}</td>
                        <td style={{ whiteSpace: 'normal' }}>{d.objet}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatEuros(d.montant_ht)}</td>
                        <td>
                          <span
                            className="pill"
                            style={{ background: couleur(d.societe_id).bg, color: couleur(d.societe_id).fg, textTransform: 'none', letterSpacing: 0 }}
                          >
                            {d.societe}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {data.sites.length === 0 ? (
            <div className="empty-state">Aucune vacation validee pour ce mois.</div>
          ) : (
            <div className="scroll-zone">
            {data.sites.map((s) => (
              <div key={s.site_id} style={{ marginBottom: 18 }}>
                <div className="flex-between" style={{ marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700 }}>{s.site}</span>
                    <span className="muted"> · {s.client || 'Site sans client'}</span>
                    {s.mode === 'vacation' && <span className="pill pill-info">A la vacation</span>}
                    {s.mode === 'forfait' && <span className="pill pill-info">Forfait mensuel</span>}
                    {s.force && <span className="pill pill-warning">Montant saisi manuellement</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        setForcage(
                          forcage?.site_id === s.site_id
                            ? null
                            : { site_id: s.site_id, montant: s.force ? String(s.force.montant) : '', libelle: s.force?.libelle || '' }
                        )
                      }
                    >
                      {forcage?.site_id === s.site_id ? 'Fermer' : 'Montant manuel'}
                    </button>
                    <div style={{ fontWeight: 700 }}>{formatEuros(s.montant)} HT</div>
                  </div>
                </div>
                {forcage?.site_id === s.site_id && (
                  <form className="entry" style={{ marginBottom: 8 }} onSubmit={enregistrerForcage}>
                    <div className="small muted" style={{ marginBottom: 8 }}>
                      Facturation speciale de ce site pour {libelle} : le montant saisi remplace le montant calcule.
                    </div>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                      <div className="field" style={{ margin: 0 }}>
                        <label>Montant HT (EUR)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={forcage.montant}
                          onChange={(e) => setForcage((f) => ({ ...f, montant: e.target.value }))}
                          style={{ width: 140, textAlign: 'right' }}
                          required
                        />
                      </div>
                      <div className="field" style={{ margin: 0, flex: 1, minWidth: 200 }}>
                        <label>Libelle (optionnel)</label>
                        <input
                          type="text"
                          placeholder="Ex. forfait evenement, prestation exceptionnelle"
                          value={forcage.libelle}
                          onChange={(e) => setForcage((f) => ({ ...f, libelle: e.target.value }))}
                        />
                      </div>
                      <button className="btn btn-primary btn-sm" type="submit">
                        Enregistrer
                      </button>
                      {s.force && (
                        <button className="btn btn-ghost btn-sm" type="button" onClick={(e) => enregistrerForcage(e, true)}>
                          Revenir au calcul automatique
                        </button>
                      )}
                    </div>
                  </form>
                )}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Poste</th>
                        <th style={{ textAlign: 'right' }}>Vacations</th>
                        <th style={{ textAlign: 'right' }}>Heures</th>
                        <th style={{ textAlign: 'right' }}>Tarif HT</th>
                        <th style={{ textAlign: 'right' }}>Montant HT</th>
                        <th>Societe emettrice</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.lignes.map((l) => {
                        const cle = `${s.site_id}_${l.poste_id}`;
                        const ouvert = edition === cle;
                        const totalSaisi = Object.values(saisie).reduce((a, v) => a + (Number(String(v).replace(',', '.')) || 0), 0);
                        if (l.synthese) {
                          // Ligne de forfait mensuel ou de montant saisi a la main.
                          return (
                            <tr key="synthese" style={{ background: 'var(--surface-2)' }}>
                              <td style={{ fontWeight: 600 }}>{l.poste}</td>
                              <td></td>
                              <td></td>
                              <td style={{ textAlign: 'right' }} className="muted">
                                Forfait
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>
                                {s.mode === 'forfait' && !s.force ? (
                                  <form
                                    style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      enregistrerForfait(s.site_id);
                                    }}
                                  >
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      placeholder="Forfait / mois"
                                      title="Forfait mensuel HT du site (repris automatiquement chaque mois)"
                                      value={forfaitSaisi[s.site_id] ?? (l.montant !== null ? String(l.montant).replace('.', ',') : '')}
                                      onChange={(e) => setForfaitSaisi((f) => ({ ...f, [s.site_id]: e.target.value }))}
                                      style={{
                                        width: 110,
                                        padding: '5px 8px',
                                        textAlign: 'right',
                                        borderColor: l.montant === null ? 'var(--danger)' : undefined
                                      }}
                                    />
                                    <span className="muted small">€</span>
                                    {forfaitSaisi[s.site_id] !== undefined && (
                                      <button className="btn btn-primary btn-sm" type="submit">
                                        OK
                                      </button>
                                    )}
                                  </form>
                                ) : l.montant !== null ? (
                                  formatEuros(l.montant)
                                ) : (
                                  <span className="pill pill-danger">Montant a saisir</span>
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  {l.repartition.map((r) => (
                                    <span
                                      key={r.societe_id}
                                      className="pill"
                                      style={{ background: couleur(r.societe_id).bg, color: couleur(r.societe_id).fg, textTransform: 'none', letterSpacing: 0 }}
                                    >
                                      {r.societe}
                                      {r.montant !== null && <> · {formatEuros(r.montant)}</>}
                                    </span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        }
                        return (
                          <Fragment key={l.poste_id}>
                            <tr>
                              <td style={{ fontWeight: 600 }}>{l.poste}</td>
                              <td style={{ textAlign: 'right' }}>{l.nb_vacations}</td>
                              <td style={{ textAlign: 'right' }}>{formatHeures(l.heures)}</td>
                              <td style={{ textAlign: 'right' }}>
                                {l.inclus ? (
                                  <span className="muted">Inclus</span>
                                ) : l.tarif !== null ? (
                                  `${formatEuros(l.tarif)}/${l.unite === 'vacation' ? 'vac.' : 'h'}`
                                ) : (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder={l.unite === 'vacation' ? 'Tarif €/vac.' : 'Tarif €/h'}
                                    style={{ width: 100, padding: '5px 8px', textAlign: 'right', borderColor: 'var(--danger)' }}
                                    onBlur={(e) => saisirTarif(s, l, e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                                  />
                                )}
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>
                                {l.inclus ? (
                                  <span className="muted">&mdash;</span>
                                ) : l.montant !== null ? (
                                  formatEuros(l.montant)
                                ) : (
                                  <span className="pill pill-danger">Tarif manquant</span>
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                  {l.repartition.map((r) => (
                                    <span
                                      key={r.societe_id}
                                      className="pill"
                                      style={{ background: couleur(r.societe_id).bg, color: couleur(r.societe_id).fg, textTransform: 'none', letterSpacing: 0 }}
                                    >
                                      {r.societe} · {formatHeures(r.heures)}
                                    </span>
                                  ))}
                                  {l.ecart > 0 && <span className="pill pill-danger">+{formatHeures(l.ecart)} en trop</span>}
                                  <button className="btn btn-secondary btn-sm" onClick={() => ouvrirRepartition(s, l)}>
                                    {ouvert ? 'Fermer' : 'Repartir'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                            {ouvert && (
                              <tr style={{ background: 'var(--surface-2)' }}>
                                <td colSpan={6} style={{ whiteSpace: 'normal' }}>
                                  <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                                    {societes
                                      .filter((x) => Object.prototype.hasOwnProperty.call(saisie, x.id))
                                      .map((x) => (
                                        <div className="field" style={{ margin: 0 }} key={x.id}>
                                          <label>{x.nom}</label>
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="0"
                                            value={saisie[x.id]}
                                            onChange={(e) => majSaisie(l, x.id, e.target.value)}
                                            style={{ width: 120, textAlign: 'right' }}
                                          />
                                        </div>
                                      ))}
                                    <div className="small" style={{ paddingBottom: 10 }}>
                                      {formatHeures(totalSaisi)} / {formatHeures(l.heures)}
                                      {totalSaisi < l.heures - 0.001 && (
                                        <span className="muted">
                                          {' '}
                                          · reste {formatHeures(l.heures - totalSaisi)} a la societe par defaut
                                        </span>
                                      )}
                                      {totalSaisi > l.heures + 0.001 && <span style={{ color: 'var(--danger)' }}> · trop d&apos;heures</span>}
                                    </div>
                                    <div style={{ display: 'flex', gap: 8, paddingBottom: 4 }}>
                                      <button className="btn btn-primary btn-sm" onClick={() => enregistrerRepartition(s, l)}>
                                        Enregistrer
                                      </button>
                                      {l.repartie && (
                                        <button className="btn btn-ghost btn-sm" onClick={() => enregistrerRepartition(s, l, true)}>
                                          Reinitialiser
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                      <tr style={{ background: 'var(--surface-2)' }}>
                        <td style={{ fontWeight: 700 }}>Total site</td>
                        <td></td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatHeures(s.heures)}</td>
                        <td></td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatEuros(s.montant)}</td>
                        <td></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            </div>
          )}

          <form onSubmit={ajouterSociete} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 10 }}>
            <div className="field" style={{ margin: 0 }}>
              <label>Societes emettrices : {societes.map((x) => x.nom).join(', ')}</label>
              <input
                type="text"
                placeholder="Ajouter une societe emettrice"
                value={nouvelleSociete}
                onChange={(e) => setNouvelleSociete(e.target.value)}
                style={{ minWidth: 260 }}
              />
            </div>
            <button className="btn btn-secondary btn-sm" type="submit" disabled={!nouvelleSociete.trim()}>
              Ajouter
            </button>
          </form>
        </>
      )}
    </div>

    <Devis mois={mois} onChange={charger} />
    </>
  );
}
