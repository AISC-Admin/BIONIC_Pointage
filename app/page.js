'use client';

import { useEffect, useState, useCallback, useRef, Fragment } from 'react';
import { OPTIONS_PAUSE, libellePause } from '@/lib/pause';
import { Brand, CompassRose } from './components/Brand';
import { LANGUES, LOCALES, traduire, traduireErreur, pluriel } from './i18n';

function moisCourant() {
  return new Date().toISOString().slice(0, 7);
}

function libelleMois(mois, locale) {
  const [annee, m] = mois.split('-').map(Number);
  const d = new Date(Date.UTC(annee, m - 1, 1));
  const libelle = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  return libelle.charAt(0).toUpperCase() + libelle.slice(1);
}

function decalerMois(mois, delta) {
  const [annee, m] = mois.split('-').map(Number);
  const d = new Date(Date.UTC(annee, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatEuros(valeur, locale) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(valeur || 0);
}

function formatDate(iso, locale) {
  const d = new Date(iso);
  return d.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short' });
}

function entreeVide() {
  return { site_id: '', poste_id: '', heure_debut: '', heure_fin: '', pause_minutes: 0 };
}

function chargerLangue() {
  try {
    const sauvegardee = window.localStorage.getItem('pointage_langue');
    if (sauvegardee && LANGUES.some((l) => l.code === sauvegardee)) return sauvegardee;
  } catch (e) {
    // localStorage indisponible (navigation privee, etc.) : on garde le francais par defaut.
  }
  return 'fr';
}

function LangueSwitch({ langue, onChange, sombre }) {
  return (
    <div className={`lang-switch${sombre ? ' lang-switch-sombre' : ''}`}>
      {LANGUES.map((l) => (
        <button
          key={l.code}
          type="button"
          className={`lang-switch-btn${langue === l.code ? ' active' : ''}`}
          onClick={() => onChange(l.code)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

export default function EmployeePage() {
  const [chargement, setChargement] = useState(true);
  const [moi, setMoi] = useState(null);
  const [langue, setLangue] = useState('fr');

  // --- ecran de connexion ---
  const [nom, setNom] = useState('');
  const [code, setCode] = useState('');
  const [erreurConnexion, setErreurConnexion] = useState(null);
  const [connexionEnCours, setConnexionEnCours] = useState(false);

  // --- donnees app ---
  const [mois, setMois] = useState(moisCourant());
  const [gains, setGains] = useState(null);
  const [vacations, setVacations] = useState([]);
  const [planning, setPlanning] = useState([]);
  // Mois affiche dans la carte Planning (peut avancer seul, pour voir le
  // planning du mois prochain sans changer le reste de la page).
  const [moisPlanning, setMoisPlanning] = useState(moisCourant());
  const [planningVersion, setPlanningVersion] = useState(0);
  const [documents, setDocuments] = useState([]);
  // Creneau du planning en cours de pointage : { id, heure_debut, heure_fin, poste_id }
  const [pointage, setPointage] = useState(null);
  const [pointageEnvoi, setPointageEnvoi] = useState(false);
  const [messagePlanning, setMessagePlanning] = useState(null);
  const derniereDemande = useRef(0);
  const [options, setOptions] = useState({ sites: [], postes: [] });

  // --- formulaire de saisie ---
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [entrees, setEntrees] = useState([entreeVide()]);
  const [enregistrement, setEnregistrement] = useState(false);
  const [messageForm, setMessageForm] = useState(null);

  useEffect(() => {
    setLangue(chargerLangue());
  }, []);

  function changerLangue(code) {
    setLangue(code);
    try {
      window.localStorage.setItem('pointage_langue', code);
    } catch (e) {
      // rien a faire si le stockage local est indisponible
    }
  }

  const t = useCallback((cle) => traduire(langue, cle), [langue]);
  const locale = LOCALES[langue] || LOCALES.fr;

  const chargerSession = useCallback(async () => {
    const res = await fetch('/api/me');
    if (res.ok) {
      setMoi(await res.json());
    } else {
      setMoi(null);
    }
    setChargement(false);
  }, []);

  useEffect(() => {
    chargerSession();
  }, [chargerSession]);

  const chargerDonnees = useCallback(async (moisCible) => {
    const demande = ++derniereDemande.current;
    const [rGains, rVac, rOpt] = await Promise.all([
      fetch(`/api/me/earnings?mois=${moisCible}`),
      fetch(`/api/me/shifts?mois=${moisCible}`),
      fetch('/api/options')
    ]);
    // Reponse d'un mois precedent arrivee en retard : on l'ignore.
    if (demande !== derniereDemande.current) return;
    if (rGains.ok) setGains(await rGains.json());
    if (rVac.ok) setVacations((await rVac.json()).vacations);
    if (rOpt.ok) setOptions(await rOpt.json());
  }, []);

  useEffect(() => {
    if (moi) chargerDonnees(mois);
  }, [moi, mois, chargerDonnees]);

  // Documents administratifs du salarie (fiches de paie, contrat...).
  useEffect(() => {
    if (!moi) return;
    fetch('/api/me/documents')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setDocuments(d.documents))
      .catch(() => {});
  }, [moi]);

  // La carte Planning suit le mois choisi en haut de page...
  useEffect(() => {
    setMoisPlanning(mois);
  }, [mois]);

  // ...et charge son propre mois (ignore les reponses perimees).
  useEffect(() => {
    if (!moi) return undefined;
    let actuel = true;
    fetch(`/api/me/planning?mois=${moisPlanning}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (actuel && d) setPlanning(d.planning);
      })
      .catch(() => {});
    return () => {
      actuel = false;
    };
  }, [moi, moisPlanning, planningVersion]);

  // Date du jour (locale) au format YYYY-MM-DD : seuls les creneaux passes
  // ou du jour peuvent etre pointes.
  function aujourdhuiIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // Le salarie confirme (ou corrige) l'horaire d'un creneau effectue :
  // une vacation est enregistree a partir du planning.
  async function validerCreneau(e) {
    e.preventDefault();
    if (!pointage) return;
    setPointageEnvoi(true);
    setMessagePlanning(null);
    try {
      const res = await fetch(`/api/me/planning/${pointage.id}/valider`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heure_debut: pointage.heure_debut,
          heure_fin: pointage.heure_fin,
          poste_id: pointage.poste_id || null,
          pause_minutes: Number(pointage.pause_minutes) || 0
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessagePlanning({ type: 'error', texte: traduireErreur(langue, data.code, data.erreur) });
        return;
      }
      setMessagePlanning({ type: 'success', texte: t('doneSuccess') });
      setPointage(null);
      setPlanningVersion((v) => v + 1);
      chargerDonnees(mois);
    } catch {
      setMessagePlanning({ type: 'error', texte: traduireErreur(langue, null, null) });
    } finally {
      setPointageEnvoi(false);
    }
  }

  async function connexion(e) {
    e.preventDefault();
    setErreurConnexion(null);
    setConnexionEnCours(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nom, code })
      });
      const data = await res.json();
      if (!res.ok) {
        setErreurConnexion(traduireErreur(langue, data.code, data.erreur));
        return;
      }
      if (data.role === 'admin') {
        window.location.href = '/admin';
        return;
      }
      if (data.role === 'client') {
        window.location.href = '/client';
        return;
      }
      setMoi(data);
    } finally {
      setConnexionEnCours(false);
    }
  }

  async function deconnexion() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setMoi(null);
    setVacations([]);
    setGains(null);
  }

  function majEntree(index, champ, valeur) {
    setEntrees((prev) => prev.map((e, i) => (i === index ? { ...e, [champ]: valeur } : e)));
  }

  function ajouterEntree() {
    setEntrees((prev) => (prev.length >= 6 ? prev : [...prev, entreeVide()]));
  }

  function retirerEntree(index) {
    setEntrees((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function enregistrerVacations(e) {
    e.preventDefault();
    setMessageForm(null);
    setEnregistrement(true);
    try {
      const res = await fetch('/api/me/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, entries: entrees })
      });
      const data = await res.json();
      if (!res.ok) {
        setMessageForm({ type: 'error', texte: traduireErreur(langue, data.code, data.erreur) });
        return;
      }
      setMessageForm({ type: 'success', texte: t('saveSuccess') });
      setEntrees([entreeVide()]);
      if (mois === moisCourant() || mois === date.slice(0, 7)) {
        chargerDonnees(mois);
      }
      if (date.slice(0, 7) !== mois) setMois(date.slice(0, 7));
    } finally {
      setEnregistrement(false);
    }
  }

  async function supprimerVacation(id) {
    try {
      const res = await fetch(`/api/me/shifts/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        window.alert(traduireErreur(langue, data.code, data.erreur));
        return;
      }
    } catch {
      window.alert(traduireErreur(langue, null, null));
      return;
    }
    chargerDonnees(mois);
  }

  if (chargement) {
    return (
      <div className="page">
        <div className="center-loading">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  if (!moi) {
    return (
      <div className="page">
        <div className="auth-wrap">
          <div className="compass-rose-wrap">
            <CompassRose className="compass-rose" />
          </div>
          <div className="auth-card">
            <div className="auth-brand">
              <Brand subtitle={t('loginSubtitle')} />
            </div>
            <LangueSwitch langue={langue} onChange={changerLangue} sombre />
            {erreurConnexion && <div className="alert alert-error">{erreurConnexion}</div>}
            <form onSubmit={connexion}>
              <div className="field">
                <label htmlFor="nom">{t('lastName')}</label>
                <input
                  id="nom"
                  type="text"
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  autoComplete="family-name"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="code">{t('code')}</label>
                <input
                  id="code"
                  type="password"
                  inputMode="numeric"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              <button className="btn btn-primary btn-block" type="submit" disabled={connexionEnCours}>
                {connexionEnCours ? t('loggingIn') : t('login')}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="topbar">
        <div className="topbar-inner">
          <Brand subtitle={moi.prenom ? `${moi.prenom} ${moi.nom}` : moi.nom} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <LangueSwitch langue={langue} onChange={changerLangue} sombre />
            <button className="btn btn-ghost" onClick={deconnexion}>
              {t('logout')}
            </button>
          </div>
        </div>
      </div>

      <div className="shell section-gap">
        <div className="earnings-card">
          <div className="earnings-label">{t('earningsLabel')}</div>
          <div className="earnings-amount">{formatEuros(gains?.totalMontant, locale)}</div>
          <div className="earnings-meta">
            {(gains?.totalHeures || 0).toFixed(2)} h &middot; {gains?.nbVacations || 0}{' '}
            {pluriel(langue, gains?.nbVacations || 0, 'vacationOne', 'vacationOther')}
          </div>
          <div className="earnings-month-nav">
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setMois((m) => decalerMois(m, -1))}
              aria-label={t('monthPrev')}
              title={t('monthPrev')}
            >
              &larr;
            </button>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{libelleMois(mois, locale)}</div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setMois((m) => decalerMois(m, 1))}
              disabled={mois >= decalerMois(moisCourant(), 12)}
              aria-label={t('monthNext')}
              title={t('monthNext')}
            >
              &rarr;
            </button>
          </div>
        </div>

        <div className="card">
          <div className="flex-between" style={{ marginBottom: 14 }}>
            <div className="card-title" style={{ margin: 0 }}>
              {t('planningTitle')(libelleMois(moisPlanning, locale))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setMoisPlanning((m) => decalerMois(m, -1))}
                aria-label={t('monthPrev')}
                title={t('monthPrev')}
              >
                &larr;
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setMoisPlanning((m) => decalerMois(m, 1))}
                disabled={moisPlanning >= decalerMois(moisCourant(), 12)}
                aria-label={t('monthNext')}
                title={t('monthNext')}
              >
                &rarr;
              </button>
            </div>
          </div>
          {messagePlanning && (
            <div className={`alert ${messagePlanning.type === 'error' ? 'alert-error' : 'alert-success'}`}>{messagePlanning.texte}</div>
          )}
          {planning.length === 0 ? (
            <div className="empty-state">{t('planningEmptyState')}</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('dayLabel')}</th>
                    <th>{t('siteLabel')}</th>
                    <th>{t('posteLabel')}</th>
                    <th>{t('scheduleLabel')}</th>
                    <th>{t('noteLabel')}</th>
                    <th>{t('statusLabel')}</th>
                  </tr>
                </thead>
                <tbody>
                  {planning.map((p) => (
                    <Fragment key={p.id}>
                      <tr style={p.type === 'repos' ? { background: 'var(--surface-2)' } : undefined}>
                        <td style={{ fontWeight: 600 }}>{formatDate(p.planning_date, locale)}</td>
                        {p.type === 'repos' ? (
                          <td colSpan={3}>
                            <span className="pill pill-info">{t('restDay')}</span>
                          </td>
                        ) : (
                          <>
                            <td>{p.site}</td>
                            <td>{p.poste || '—'}</td>
                            <td>
                              {p.heure_debut}&ndash;{p.heure_fin}
                              {p.pause_minutes > 0 && (
                                <span className="muted"> ({t('pauseLabel')} {libellePause(p.pause_minutes)})</span>
                              )}
                              {p.shift_id &&
                                (p.shift_heure_debut !== p.heure_debut || p.shift_heure_fin !== p.heure_fin) && (
                                  <> &rarr; {p.shift_heure_debut}&ndash;{p.shift_heure_fin}</>
                                )}
                            </td>
                          </>
                        )}
                        <td style={{ whiteSpace: 'normal', minWidth: 120 }}>{p.note || ''}</td>
                        <td>
                          {p.type !== 'repos' &&
                            (p.shift_id ? (
                              <span className={`pill ${p.shift_valide ? 'pill-success' : 'pill-warning'}`} title={p.shift_valide ? '' : t('awaitingApproval')}>
                                {p.shift_valide ? t('validated') : t('doneTag')}
                              </span>
                            ) : (
                              p.planning_date <= aujourdhuiIso() &&
                              pointage?.id !== p.id && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => {
                                    setMessagePlanning(null);
                                    setPointage({ id: p.id, heure_debut: p.heure_debut, heure_fin: p.heure_fin, poste_id: p.poste_id || '', pause_minutes: Number(p.pause_minutes) || 0 });
                                  }}
                                >
                                  {t('markDone')}
                                </button>
                              )
                            ))}
                        </td>
                      </tr>
                      {pointage?.id === p.id && (
                        <tr>
                          <td colSpan={6} style={{ whiteSpace: 'normal', background: 'var(--surface-2)' }}>
                        <form className="entry" style={{ margin: 0 }} onSubmit={validerCreneau}>
                          <div className="small muted" style={{ marginBottom: 10 }}>{t('doneHint')}</div>
                          <div className="row">
                            <div className="field">
                              <label>{t('startLabel')}</label>
                              <input
                                type="time"
                                value={pointage.heure_debut}
                                onChange={(ev) => setPointage((x) => ({ ...x, heure_debut: ev.target.value }))}
                                required
                              />
                            </div>
                            <div className="field">
                              <label>{t('endLabel')}</label>
                              <input
                                type="time"
                                value={pointage.heure_fin}
                                onChange={(ev) => setPointage((x) => ({ ...x, heure_fin: ev.target.value }))}
                                required
                              />
                            </div>
                            <div className="field">
                              <label>{t('pauseLabel')}</label>
                              <select
                                value={pointage.pause_minutes}
                                onChange={(ev) => setPointage((x) => ({ ...x, pause_minutes: Number(ev.target.value) }))}
                              >
                                {OPTIONS_PAUSE.map((m) => (
                                  <option key={m} value={m}>
                                    {m === 0 ? t('noPause') : libellePause(m)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {!p.poste_id && (
                              <div className="field">
                                <label>{t('posteLabel')}</label>
                                <select
                                  value={pointage.poste_id}
                                  onChange={(ev) => setPointage((x) => ({ ...x, poste_id: ev.target.value }))}
                                  required
                                >
                                  <option value="">{t('choosePoste')}</option>
                                  {options.postes.map((o) => (
                                    <option key={o.id} value={o.id}>
                                      {o.nom}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button className="btn btn-primary btn-sm" type="submit" disabled={pointageEnvoi}>
                              {pointageEnvoi ? t('saving') : t('confirmShift')}
                            </button>
                            <button className="btn btn-secondary btn-sm" type="button" onClick={() => setPointage(null)}>
                              {t('cancel')}
                            </button>
                          </div>
                        </form>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title">{t('myDocumentsTitle')}</div>
          {documents.length === 0 ? (
            <div className="empty-state">{t('myDocumentsEmpty')}</div>
          ) : (
            <div className="list">
              {documents.map((d) => (
                <div className="list-row" key={d.id}>
                  <div className="list-row-main">
                    <div className="list-row-title">
                      {(t('docTypes') || {})[d.type] || d.type}
                      {d.periode && ` · ${libelleMois(d.periode, locale)}`}
                    </div>
                    <div className="list-row-sub">{d.nom}</div>
                  </div>
                  <a className="btn btn-secondary btn-sm" href={`/api/me/documents/${d.id}`} target="_blank" rel="noreferrer">
                    {t('openDoc')}
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title">{t('addVacationTitle')}</div>
          {messageForm && (
            <div className={`alert ${messageForm.type === 'error' ? 'alert-error' : 'alert-success'}`}>
              {messageForm.texte}
            </div>
          )}
          <form onSubmit={enregistrerVacations}>
            <div className="field">
              <label htmlFor="date">{t('dayLabel')}</label>
              <input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>

            {entrees.map((entree, index) => (
              <div className="entry" key={index}>
                <div className="entry-head">
                  <span className="entry-num">
                    {entrees.length > 1 ? t('vacationNumbered')(index + 1) : t('vacationLabel')}
                  </span>
                  {entrees.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => retirerEntree(index)}
                    >
                      {t('remove')}
                    </button>
                  )}
                </div>
                <div className="field">
                  <label>{t('siteLabel')}</label>
                  <select
                    value={entree.site_id}
                    onChange={(e) => majEntree(index, 'site_id', e.target.value)}
                    required
                  >
                    <option value="">{t('chooseSite')}</option>
                    {options.sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nom}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>{t('posteLabel')}</label>
                  <select
                    value={entree.poste_id}
                    onChange={(e) => majEntree(index, 'poste_id', e.target.value)}
                    required
                  >
                    <option value="">{t('choosePoste')}</option>
                    {options.postes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nom} &middot; {formatEuros(p.taux_horaire, locale)}/h
                      </option>
                    ))}
                  </select>
                </div>
                <div className="row">
                  <div className="field">
                    <label>{t('startLabel')}</label>
                    <input
                      type="time"
                      value={entree.heure_debut}
                      onChange={(e) => majEntree(index, 'heure_debut', e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>{t('endLabel')}</label>
                    <input
                      type="time"
                      value={entree.heure_fin}
                      onChange={(e) => majEntree(index, 'heure_fin', e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>{t('pauseLabel')}</label>
                    <select value={entree.pause_minutes} onChange={(e) => majEntree(index, 'pause_minutes', Number(e.target.value))}>
                      {OPTIONS_PAUSE.map((m) => (
                        <option key={m} value={m}>
                          {m === 0 ? t('noPause') : libellePause(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}

            <div className="flex-between" style={{ marginTop: 14, marginBottom: 16 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={ajouterEntree}>
                {t('addAnotherVacation')}
              </button>
              <span className="small muted">{t('multivacationTag')}</span>
            </div>

            <button className="btn btn-primary btn-block" type="submit" disabled={enregistrement}>
              {enregistrement ? t('saving') : t('save')}
            </button>
          </form>
        </div>

        <div className="card">
          <div className="card-title">{t('yourVacationsTitle')(libelleMois(mois, locale))}</div>
          {vacations.length === 0 ? (
            <div className="empty-state">{t('emptyState')}</div>
          ) : (
            <div className="list">
              {vacations.map((v) => (
                <div className="list-row" key={v.id}>
                  <div className="list-row-main">
                    <div className="list-row-title">
                      {formatDate(v.shift_date, locale)} &middot; {v.site}
                    </div>
                    <div className="list-row-sub">
                      {v.poste} &middot; {v.heure_debut}&ndash;{v.heure_fin} &middot;{' '}
                      {Number(v.duree_heures).toFixed(2)} h
                      {v.pause_minutes > 0 && ` (${t('pauseLabel')} ${libellePause(v.pause_minutes)})`}
                      {v.modifie_par_manager && (
                        <span className="pill pill-danger" style={{ marginLeft: 8 }}>
                          {t('modifiedByManager')}
                        </span>
                      )}
                      {v.valide && <span className="pill pill-success" style={{ marginLeft: 8 }}>{t('validated')}</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="list-row-amount">{formatEuros(v.montant, locale)}</div>
                    {!v.valide && !v.modifie_par_manager && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => supprimerVacation(v.id)}
                        aria-label={t('deleteTitle')}
                        title={t('deleteTitle')}
                      >
                        &times;
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
