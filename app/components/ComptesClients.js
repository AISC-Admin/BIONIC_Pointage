'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { upload } from '@vercel/blob/client';
import { TYPES_DOCUMENTS_CLIENT } from '@/lib/constantesClients';

function nomFichierSur(nom) {
  return nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Documents deposes pour un compte client (contrat, avenant, planning,
// fiche de poste, piece d'identite salarie, facture...). Le client les
// retrouve dans l'onglet Documents de son espace.
function DocumentsCompte({ compteId }) {
  const [documents, setDocuments] = useState(null);
  const [type, setType] = useState(TYPES_DOCUMENTS_CLIENT[0]);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState(null);

  const charger = useCallback(async () => {
    const res = await fetch(`/api/admin/comptes-clients/${compteId}/documents`);
    setDocuments(res.ok ? (await res.json()).documents : []);
  }, [compteId]);

  useEffect(() => {
    charger();
  }, [charger]);

  async function ajouter(e) {
    const fichiers = [...(e.target.files || [])];
    e.target.value = '';
    if (fichiers.length === 0) return;
    setErreur(null);
    setEnvoi(true);
    try {
      for (const f of fichiers) {
        if (f.size > 10 * 1024 * 1024) {
          setErreur(`${f.name} : le document depasse 10 Mo.`);
          continue;
        }
        const blob = await upload(`clients/comptes/${compteId}/${nomFichierSur(f.name)}`, f, {
          access: 'private',
          handleUploadUrl: '/api/admin/base-salaries/upload'
        });
        const res = await fetch(`/api/admin/comptes-clients/${compteId}/documents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type, nom: f.name, url: blob.url })
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          setErreur(d.erreur || 'Document non enregistre.');
        }
      }
    } catch (err) {
      setErreur(`Envoi interrompu : ${err.message}`);
    } finally {
      setEnvoi(false);
      charger();
    }
  }

  async function supprimer(d) {
    if (!window.confirm(`Supprimer le document ${d.type} (${d.nom || ''}) ?`)) return;
    await fetch(`/api/admin/comptes-clients/documents/${d.id}`, { method: 'DELETE' });
    charger();
  }

  return (
    <div style={{ padding: '12px 4px 18px' }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Documents du compte client</div>
      <div className="muted small" style={{ marginBottom: 8 }}>
        Le client retrouve ces documents dans l&apos;onglet Documents de son espace.
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 10 }}>
        <div className="field" style={{ margin: 0, minWidth: 220 }}>
          <label>Type de document</label>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES_DOCUMENTS_CLIENT.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <label className="btn btn-primary btn-sm" style={{ margin: 0, cursor: envoi ? 'wait' : 'pointer', textTransform: 'none', letterSpacing: 0, color: '#fff' }}>
          {envoi ? 'Envoi...' : 'Ajouter un document'}
          <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,image/*" multiple onChange={ajouter} disabled={envoi} hidden />
        </label>
      </div>
      {erreur && <div className="alert alert-error">{erreur}</div>}
      {!documents ? (
        <div className="muted small">Chargement...</div>
      ) : documents.length === 0 ? (
        <div className="muted small">Aucun document.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Fichier</th>
                <th>Ajoute le</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => (
                <tr key={d.id}>
                  <td style={{ fontWeight: 600 }}>{d.type}</td>
                  <td style={{ whiteSpace: 'normal' }}>
                    <a href={`/api/admin/base-salaries/fichier?url=${encodeURIComponent(d.url)}`} target="_blank" rel="noreferrer" data-no-translate="">
                      {d.nom || 'Ouvrir'}
                    </a>
                  </td>
                  <td>{d.created_at.split('-').reverse().join('/')}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn btn-danger btn-sm" onClick={() => supprimer(d)}>Supprimer</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Onglet "Comptes clients" : le responsable cree des acces (identifiant +
// code) pour ses clients et choisit, pour chacun, les profils de la base
// salaries visibles : profil par profil et/ou par metier (tous les profils
// de ce poste, y compris ceux ajoutes plus tard).
export default function ComptesClients() {
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ identifiant: '', code: '', nom: '', client_id: '' });
  const [ouvert, setOuvert] = useState(null);
  const [docsOuvert, setDocsOuvert] = useState(null);
  const [selection, setSelection] = useState({ fiches: [], metiers: [], sites: [] });
  const [recherche, setRecherche] = useState('');

  const charger = useCallback(async () => {
    const res = await fetch('/api/admin/comptes-clients');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErreur(data.erreur || 'Chargement impossible.');
    setDonnees(data);
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  async function appeler(url, methode, corps) {
    setErreur('');
    setMessage('');
    const res = await fetch(url, {
      method: methode,
      headers: { 'Content-Type': 'application/json' },
      body: corps ? JSON.stringify(corps) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErreur(data.erreur || 'Operation impossible.');
      return null;
    }
    return data;
  }

  async function creer(e) {
    e.preventDefault();
    const r = await appeler('/api/admin/comptes-clients', 'POST', form);
    if (!r) return;
    setForm({ identifiant: '', code: '', nom: '', client_id: '' });
    setMessage('Compte client cree.');
    await charger();
    ouvrir({ id: r.id, fiches: [], metiers: [], sites: [], client_id: Number(form.client_id) || null });
  }

  function ouvrir(compte) {
    if (ouvert === compte.id) return setOuvert(null);
    setOuvert(compte.id);
    setSelection({ fiches: compte.fiches, metiers: compte.metiers, sites: compte.sites || [] });
    setRecherche('');
  }

  async function enregistrerSelection(id) {
    if (await appeler(`/api/admin/comptes-clients/${id}`, 'PATCH', selection)) {
      setMessage('Acces enregistres.');
      charger();
    }
  }

  async function modifier(id, champs, msg) {
    if (await appeler(`/api/admin/comptes-clients/${id}`, 'PATCH', champs)) {
      if (msg) setMessage(msg);
      charger();
    }
  }

  async function nouveauCode(c) {
    const code = window.prompt('Nouveau code pour ' + (c.nom || c.identifiant) + ' (4 caracteres minimum) :');
    if (code) modifier(c.id, { code }, 'Code modifie.');
  }

  async function supprimer(c) {
    if (!window.confirm('Supprimer le compte client ' + (c.nom || c.identifiant) + ' ?')) return;
    if (await appeler(`/api/admin/comptes-clients/${c.id}`, 'DELETE')) charger();
  }

  function basculer(champ, valeur) {
    setSelection((s) => ({
      ...s,
      [champ]: s[champ].includes(valeur) ? s[champ].filter((x) => x !== valeur) : [...s[champ], valeur]
    }));
  }

  const profilsFiltres = useMemo(() => {
    if (!donnees) return [];
    const q = recherche.trim().toLowerCase();
    return donnees.profils.filter(
      (p) => !q || `${p.nom} ${p.prenom || ''} ${p.poste || ''}`.toLowerCase().includes(q)
    );
  }, [donnees, recherche]);

  if (!donnees) {
    return <div className="card">{erreur ? <div className="alert alert-error">{erreur}</div> : <div className="muted">Chargement...</div>}</div>;
  }

  return (
    <div>
      <div className="card">
        <div className="card-title">Creer un compte client</div>
        <p className="muted small">
          Le client se connecte sur la page d&apos;accueil avec son identifiant et son code. Il voit uniquement les profils
          que vous lui ouvrez : photo, book photos, nom, prenom, date de naissance, poste et Fiche Presentation Commerciale.
        </p>
        <form onSubmit={creer} className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <div className="field">
            <label>Identifiant</label>
            <input value={form.identifiant} onChange={(e) => setForm({ ...form, identifiant: e.target.value })} required />
          </div>
          <div className="field">
            <label>Code</label>
            <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required minLength={4} />
          </div>
          <div className="field">
            <label>Nom affiche</label>
            <input value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} placeholder="Ex. Hotel Le Grand" />
          </div>
          <div className="field">
            <label>Client rattache</label>
            <select value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}>
              <option value="">Aucun</option>
              {donnees.clients.map((c) => (
                <option key={c.id} value={c.id}>{c.raison_sociale}</option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary" type="submit">Creer le compte</button>
        </form>
        {erreur && <div className="alert alert-error" style={{ marginTop: 10 }}>{erreur}</div>}
        {message && <div className="alert alert-success" style={{ marginTop: 10 }}>{message}</div>}
      </div>

      <div className="card">
        <div className="card-title">Comptes clients ({donnees.comptes.length})</div>
        {donnees.comptes.length === 0 && <div className="empty-state">Aucun compte client.</div>}
        <div className="list">
          {donnees.comptes.map((c) => (
            <div key={c.id}>
              <div className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">
                    {c.nom || c.identifiant}{' '}
                    <span className={`pill ${c.actif ? 'pill-success' : 'pill-danger'}`}>{c.actif ? 'Actif' : 'Desactive'}</span>
                  </div>
                  <div className="list-row-sub">
                    Identifiant : <span data-no-translate="">{c.identifiant}</span>
                    {c.client ? <> &middot; Client : <span data-no-translate="">{c.client}</span></> : null} &middot;{' '}
                    {c.fiches.length} profil(s), {c.metiers.length} metier(s), {(c.sites || []).length} site(s) rattache(s)
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn btn-primary btn-sm" onClick={() => ouvrir(c)}>
                    {ouvert === c.id ? 'Fermer' : 'Profils visibles'}
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={() => setDocsOuvert((d) => (d === c.id ? null : c.id))}>
                    {docsOuvert === c.id ? 'Fermer les documents' : 'Documents'}
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={() => nouveauCode(c)}>Nouveau code</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => modifier(c.id, { actif: !c.actif })}>
                    {c.actif ? 'Desactiver' : 'Activer'}
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => supprimer(c)}>Supprimer</button>
                </div>
              </div>

              {docsOuvert === c.id && <DocumentsCompte compteId={c.id} />}

              {ouvert === c.id && (
                <div style={{ padding: '12px 4px 18px' }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>Sites rattaches (pointages visibles)</div>
                  <div className="muted small" style={{ marginBottom: 6 }}>
                    Le client voit le pointage horaire des vacations declarees sur ces sites (date, salarie, poste, horaires, heures,
                    statut), sans taux horaire ni montant.
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14, alignItems: 'center' }}>
                    {donnees.sites.map((st) => (
                      <span
                        key={st.id}
                        className={`pill ${selection.sites.includes(st.id) ? 'pill-info' : ''}`}
                        style={{ cursor: 'pointer', opacity: selection.sites.includes(st.id) ? 1 : 0.6 }}
                        onClick={() => basculer('sites', st.id)}
                      >
                        {selection.sites.includes(st.id) ? '✓ ' : ''}<span data-no-translate="">{st.nom}</span>
                      </span>
                    ))}
                    {c.client_id && donnees.sites.some((st) => st.client_id === c.client_id) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          setSelection((s) => ({
                            ...s,
                            sites: [...new Set([...s.sites, ...donnees.sites.filter((st) => st.client_id === c.client_id).map((st) => st.id)])]
                          }))
                        }
                      >
                        Ajouter les sites du client
                      </button>
                    )}
                  </div>

                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Metiers visibles (tous les profils de ce poste)</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                    {donnees.metiers.map((m) => (
                      <span
                        key={m}
                        className={`pill ${selection.metiers.includes(m) ? 'pill-info' : ''}`}
                        style={{ cursor: 'pointer', opacity: selection.metiers.includes(m) ? 1 : 0.6 }}
                        onClick={() => basculer('metiers', m)}
                      >
                        {selection.metiers.includes(m) ? '✓ ' : ''}<span data-no-translate="">{m}</span>
                      </span>
                    ))}
                  </div>

                  <div style={{ fontWeight: 700, marginBottom: 6 }}>
                    Profils visibles individuellement ({selection.fiches.length})
                  </div>
                  <div className="field" style={{ maxWidth: 320 }}>
                    <input placeholder="Rechercher un profil..." value={recherche} onChange={(e) => setRecherche(e.target.value)} />
                  </div>
                  <div className="table-wrap" style={{ maxHeight: 320 }}>
                    <table>
                      <thead>
                        <tr>
                          <th></th>
                          <th>Nom</th>
                          <th>Poste</th>
                        </tr>
                      </thead>
                      <tbody>
                        {profilsFiltres.map((p) => (
                          <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => basculer('fiches', p.id)}>
                            <td>
                              <input type="checkbox" readOnly checked={selection.fiches.includes(p.id)} />
                            </td>
                            <td data-no-translate="">{p.nom} {p.prenom || ''}</td>
                            <td data-no-translate="">{p.poste || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button className="btn btn-primary btn-sm" onClick={() => enregistrerSelection(c.id)}>Enregistrer les acces</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => setOuvert(null)}>Annuler</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
