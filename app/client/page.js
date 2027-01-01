'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Brand } from '../components/Brand';
import { libellePause } from '@/lib/pause';
import TraducteurAdmin, { useLangueAdmin, SelecteurLangueAdmin } from '../components/TraducteurAdmin';

// Portail client : profils de la base salaries ouverts a ce compte
// (photo, book photos, nom, prenom, date de naissance, poste et Fiche
// Presentation Commerciale). Rien d'autre n'est expose.
function age(date) {
  if (!date) return null;
  const n = new Date(date + 'T00:00:00');
  const auj = new Date();
  let a = auj.getFullYear() - n.getFullYear();
  if (auj.getMonth() < n.getMonth() || (auj.getMonth() === n.getMonth() && auj.getDate() < n.getDate())) a -= 1;
  return a;
}

const MOIS_FR = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const JOURS_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

function libelleMois(m) {
  const [y, mm] = m.split('-').map(Number);
  return `${MOIS_FR[mm - 1]} ${y}`;
}

function decalerMois(m, n) {
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mm - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function formatHeures(h) {
  return `${Number(h || 0).toFixed(2).replace('.', ',')} h`;
}

function dateFr(date) {
  if (!date) return '—';
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

export default function PortailClient() {
  const [langue, setLangue] = useLangueAdmin();
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState('');
  const [poste, setPoste] = useState('');
  const [recherche, setRecherche] = useState('');
  const [book, setBook] = useState(null); // { profil, index }
  const [vue, setVue] = useState('profils');
  const [mois, setMois] = useState(() => new Date().toISOString().slice(0, 7));
  const [pointages, setPointages] = useState(null);
  const [siteFiltre, setSiteFiltre] = useState('');
  const [signaler, setSignaler] = useState(null); // { shift_id, motif, message }
  const [sigEtat, setSigEtat] = useState(null); // { type, texte }
  const [rechargePointages, setRechargePointages] = useState(0);

  // Signalement d'une erreur ou d'une objection sur une vacation declaree :
  // remonte au responsable (onglet Anomalies + pastille sur la vacation).
  async function envoyerSignalement(e) {
    e.preventDefault();
    setSigEtat(null);
    const res = await fetch('/api/client/signalements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signaler)
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSigEtat({ type: 'error', texte: d.erreur || 'Signalement non envoye.' });
      return;
    }
    setSignaler(null);
    setSigEtat({ type: 'success', texte: 'Signalement envoye au responsable.' });
    setRechargePointages((n) => n + 1);
  }

  // Pointage horaire des sites rattaches (sans taux ni montant).
  useEffect(() => {
    if (vue !== 'pointages') return;
    let annule = false;
    setPointages(null);
    (async () => {
      const res = await fetch(`/api/client/pointages?mois=${mois}`);
      if (res.status === 401) {
        window.location.href = '/';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!annule) setPointages(res.ok ? data : { vacations: [], sites: [], erreur: data.erreur || 'Chargement impossible.' });
    })();
    return () => {
      annule = true;
    };
  }, [vue, mois, rechargePointages]);

  const vacationsFiltrees = useMemo(
    () => (pointages ? pointages.vacations.filter((v) => !siteFiltre || String(v.site_id) === siteFiltre) : []),
    [pointages, siteFiltre]
  );

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/client/profils');
      if (res.status === 401) {
        window.location.href = '/';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setErreur(data.erreur || 'Chargement impossible.');
      setDonnees(data);
    })();
  }, []);

  async function deconnexion() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  }

  const postes = useMemo(
    () => (donnees ? [...new Set(donnees.profils.map((p) => p.poste).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')) : []),
    [donnees]
  );

  const profils = useMemo(() => {
    if (!donnees) return [];
    const q = recherche.trim().toLowerCase();
    return donnees.profils.filter(
      (p) => (!poste || p.poste === poste) && (!q || `${p.nom} ${p.prenom || ''}`.toLowerCase().includes(q))
    );
  }, [donnees, poste, recherche]);

  // Photos du book : photo principale puis book photos.
  function imagesDe(p) {
    const liste = [];
    if (p.a_photo) liste.push(`/api/client/fichier?type=photo&fiche=${p.id}`);
    for (const id of p.photos) liste.push(`/api/client/fichier?type=book&id=${id}`);
    return liste;
  }

  useEffect(() => {
    if (!book) return undefined;
    function touche(e) {
      const n = imagesDe(book.profil).length;
      if (e.key === 'Escape') setBook(null);
      if (e.key === 'ArrowRight') setBook((b) => ({ ...b, index: (b.index + 1) % n }));
      if (e.key === 'ArrowLeft') setBook((b) => ({ ...b, index: (b.index - 1 + n) % n }));
    }
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [book]);

  return (
    <div className="page">
      <div className="topbar">
        <div className="topbar-inner">
          <Brand subtitle="Espace client" />
          <TraducteurAdmin langue={langue} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SelecteurLangueAdmin langue={langue} onChange={setLangue} sombre />
            <button className="btn btn-ghost" onClick={deconnexion}>Deconnexion</button>
          </div>
        </div>
      </div>

      <div className="shell section-gap">
        {erreur && <div className="alert alert-error">{erreur}</div>}
        {!donnees && !erreur && <div className="muted">Chargement...</div>}
        {donnees && (donnees.sites.length > 0 || donnees.documents.length > 0) && (
          <div className="tabs" style={{ marginBottom: 16 }}>
            <div className={`tab ${vue === 'profils' ? 'active' : ''}`} onClick={() => setVue('profils')}>
              Profils
            </div>
            {donnees.sites.length > 0 && (
              <div className={`tab ${vue === 'pointages' ? 'active' : ''}`} onClick={() => setVue('pointages')}>
                Pointages
              </div>
            )}
            {donnees.documents.length > 0 && (
              <div className={`tab ${vue === 'documents' ? 'active' : ''}`} onClick={() => setVue('documents')}>
                Documents ({donnees.documents.length})
              </div>
            )}
          </div>
        )}

        {donnees && vue === 'documents' && (
          <div className="card">
            <div className="card-title">Vos documents</div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Fichier</th>
                    <th>Ajoute le</th>
                  </tr>
                </thead>
                <tbody>
                  {donnees.documents.map((d) => (
                    <tr key={d.id}>
                      <td style={{ fontWeight: 600 }}>{d.type}</td>
                      <td style={{ whiteSpace: 'normal' }}>
                        <a href={`/api/client/fichier?type=compte&id=${d.id}`} target="_blank" rel="noreferrer" data-no-translate="">
                          {d.nom || 'Ouvrir'}
                        </a>
                      </td>
                      <td>{dateFr(d.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {donnees && vue === 'pointages' && (
          <div className="card">
            <div className="flex-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div className="card-title" style={{ margin: 0 }}>
                Pointage des vacations
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => setMois((m) => decalerMois(m, -1))}>
                  &larr;
                </button>
                <div style={{ fontWeight: 700, minWidth: 130, textAlign: 'center' }}>{libelleMois(mois)}</div>
                <button className="btn btn-secondary btn-sm" onClick={() => setMois((m) => decalerMois(m, 1))}>
                  &rarr;
                </button>
              </div>
            </div>
            {donnees.sites.length > 1 && (
              <div className="field" style={{ maxWidth: 280, marginTop: 12 }}>
                <label>Site</label>
                <select value={siteFiltre} onChange={(e) => setSiteFiltre(e.target.value)}>
                  <option value="">Tous les sites</option>
                  {donnees.sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.nom}</option>
                  ))}
                </select>
              </div>
            )}
            {!pointages && <div className="muted" style={{ marginTop: 12 }}>Chargement...</div>}
            {pointages?.erreur && <div className="alert alert-error">{pointages.erreur}</div>}
            {pointages && !pointages.erreur && (
              <>
                <div className="muted small" style={{ margin: '10px 0' }}>
                  {vacationsFiltrees.length} vacation(s) &middot; {formatHeures(vacationsFiltrees.reduce((a, v) => a + v.heures, 0))}
                </div>
                {sigEtat && (
                  <div className={`alert ${sigEtat.type === 'error' ? 'alert-error' : 'alert-success'}`}>{sigEtat.texte}</div>
                )}
                {vacationsFiltrees.length === 0 ? (
                  <div className="empty-state">Aucune vacation declaree ce mois-ci.</div>
                ) : (
                  <div className="table-wrap" style={{ maxHeight: 560 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Salarie</th>
                          <th>Poste</th>
                          {donnees.sites.length > 1 && <th>Site</th>}
                          <th>Debut</th>
                          <th>Fin</th>
                          <th>Pause</th>
                          <th style={{ textAlign: 'right' }}>Heures</th>
                          <th>Statut</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {vacationsFiltrees.map((v) => (
                          <Fragment key={v.id}>
                          <tr>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {JOURS_FR[new Date(v.date + 'T00:00:00').getDay()]} {dateFr(v.date)}
                            </td>
                            <td data-no-translate="">{v.prenom} {v.nom}</td>
                            <td data-no-translate="">{v.poste}</td>
                            {donnees.sites.length > 1 && <td data-no-translate="">{v.site}</td>}
                            <td>{v.heure_debut}</td>
                            <td>{v.heure_fin}</td>
                            <td>{v.pause_minutes > 0 ? libellePause(v.pause_minutes) : '—'}</td>
                            <td style={{ textAlign: 'right' }}>{formatHeures(v.heures)}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <span className={`pill ${v.valide ? 'pill-success' : 'pill-warning'}`}>{v.valide ? 'Validee' : 'En attente'}</span>
                              {v.modifie && (
                                <span className="pill pill-danger" style={{ marginLeft: 4 }} title="Horaires corriges par le responsable">
                                  Modifie
                                </span>
                              )}
                              {v.signalements.some((sg) => sg.statut === 'ouvert') && (
                                <span className="pill pill-danger" style={{ marginLeft: 4 }}>Signalee</span>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setSigEtat(null);
                                  setSignaler((sg) => (sg?.shift_id === v.id ? null : { shift_id: v.id, motif: pointages.motifs[0], message: '' }));
                                }}
                              >
                                {signaler?.shift_id === v.id ? 'Annuler' : 'Signaler'}
                              </button>
                            </td>
                          </tr>
                          {(v.signalements.length > 0 || signaler?.shift_id === v.id) && (
                            <tr>
                              <td colSpan={donnees.sites.length > 1 ? 10 : 9} style={{ background: 'var(--surface-2)', whiteSpace: 'normal' }}>
                                {v.signalements.map((sg) => (
                                  <div key={sg.id} className="small" style={{ marginBottom: 6 }}>
                                    <span className={`pill ${sg.statut === 'ouvert' ? 'pill-warning' : 'pill-success'}`}>
                                      {sg.statut === 'ouvert' ? 'En cours de traitement' : 'Traitee'}
                                    </span>{' '}
                                    <b>{sg.motif}</b> &middot; le {sg.le}
                                    {sg.message && <> &middot; <span data-no-translate="">{sg.message}</span></>}
                                    {sg.reponse && (
                                      <div style={{ marginTop: 2 }}>
                                        Reponse du responsable : <span data-no-translate="">{sg.reponse}</span>
                                      </div>
                                    )}
                                  </div>
                                ))}
                                {signaler?.shift_id === v.id && (
                                  <form onSubmit={envoyerSignalement} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                                    <div className="field" style={{ margin: 0, minWidth: 240 }}>
                                      <label>Motif</label>
                                      <select value={signaler.motif} onChange={(e) => setSignaler((s) => ({ ...s, motif: e.target.value }))}>
                                        {pointages.motifs.map((m) => (
                                          <option key={m} value={m}>{m}</option>
                                        ))}
                                      </select>
                                    </div>
                                    <div className="field" style={{ margin: 0, flex: 1, minWidth: 240 }}>
                                      <label>Description</label>
                                      <textarea
                                        rows={2}
                                        placeholder="Decrivez l'erreur ou votre objection (horaires reels, absence...)"
                                        value={signaler.message}
                                        onChange={(e) => setSignaler((s) => ({ ...s, message: e.target.value }))}
                                        required={signaler.motif === 'Autre'}
                                      />
                                    </div>
                                    <button className="btn btn-primary btn-sm" type="submit">Envoyer le signalement</button>
                                  </form>
                                )}
                              </td>
                            </tr>
                          )}
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {donnees && vue === 'profils' && (
          <>
            <div className="card">
              <div className="card-title">
                Profils disponibles &middot; <span data-no-translate="">{donnees.compte.nom}</span>
              </div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <div className="field" style={{ minWidth: 220 }}>
                  <label>Poste</label>
                  <select value={poste} onChange={(e) => setPoste(e.target.value)}>
                    <option value="">Tous les postes</option>
                    {postes.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ minWidth: 220 }}>
                  <label>Recherche</label>
                  <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Nom ou prenom" />
                </div>
              </div>
              <div className="muted small">{profils.length} profil(s)</div>
            </div>

            {profils.length === 0 && <div className="empty-state">Aucun profil a afficher.</div>}

            <div className="portail-grille">
              {profils.map((p) => {
                const images = imagesDe(p);
                const a = age(p.date_naissance);
                return (
                  <div key={p.id} className="portail-carte">
                    <div
                      className="portail-photo"
                      style={{ cursor: images.length ? 'zoom-in' : 'default' }}
                      onClick={() => images.length && setBook({ profil: p, index: 0 })}
                    >
                      {p.a_photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={images[0]} alt="" loading="lazy" />
                      ) : (
                        <span className="portail-initiales" data-no-translate="">
                          {(p.prenom || '').charAt(0)}{p.nom.charAt(0)}
                        </span>
                      )}
                    </div>
                    <div className="portail-infos">
                      <div className="portail-nom" data-no-translate="">
                        {p.prenom} {p.nom}
                      </div>
                      <div className="muted small">{p.poste || '—'}</div>
                      <div className="small">
                        Ne(e) le {dateFr(p.date_naissance)}
                        {a !== null && <> ({a} ans)</>}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                        {images.length > 1 && (
                          <button className="btn btn-secondary btn-sm" onClick={() => setBook({ profil: p, index: 0 })}>
                            Book ({images.length})
                          </button>
                        )}
                        {p.fiches_commerciales.map((d) => (
                          <a
                            key={d.id}
                            className="btn btn-primary btn-sm"
                            href={`/api/client/fichier?type=doc&id=${d.id}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Fiche Presentation Commerciale
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {book && (
        <div className="portail-visionneuse" onClick={() => setBook(null)}>
          <div className="portail-visionneuse-cadre" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imagesDe(book.profil)[book.index]} alt="" />
            <div className="portail-visionneuse-barre">
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setBook((b) => ({ ...b, index: (b.index - 1 + imagesDe(b.profil).length) % imagesDe(b.profil).length }))}
              >
                &larr;
              </button>
              <span data-no-translate="">
                {book.profil.prenom} {book.profil.nom} &middot; {book.index + 1} / {imagesDe(book.profil).length}
              </span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setBook((b) => ({ ...b, index: (b.index + 1) % imagesDe(b.profil).length }))}
              >
                &rarr;
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setBook(null)}>Fermer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
