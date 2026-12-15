'use client';

import { useCallback, useEffect, useState } from 'react';
import { upload } from '@vercel/blob/client';
import { TYPES_DOCUMENTS_SALARIE, TYPE_FICHE_COMMERCIALE } from '@/lib/documentsSalarie';

// Documents administratifs d'une fiche de la base salaries : fiches de paie,
// contrat, certificat de travail, attestation Pole emploi, Fiche
// Presentation Commerciale... Stockes en prive sur Vercel Blob.

function lienFichier(url) {
  return url ? `/api/admin/base-salaries/fichier?url=${encodeURIComponent(url)}` : '';
}

function nomFichierSur(nom) {
  return nom.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function moisCourant() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function libellePeriode(p) {
  if (!p) return '';
  const [a, m] = p.split('-');
  return `${m}/${a}`;
}

export default function DocumentsSalarie({ ficheId }) {
  const [documents, setDocuments] = useState([]);
  const [chargement, setChargement] = useState(true);
  const [type, setType] = useState(TYPES_DOCUMENTS_SALARIE[0]);
  const [periode, setPeriode] = useState(moisCourant());
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState(null);

  const charger = useCallback(async () => {
    const res = await fetch(`/api/admin/base-salaries/${ficheId}/documents`);
    if (res.ok) setDocuments((await res.json()).documents);
    setChargement(false);
  }, [ficheId]);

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
        const blob = await upload(`base-salaries/docs/${ficheId}/${nomFichierSur(f.name)}`, f, {
          access: 'private',
          handleUploadUrl: '/api/admin/base-salaries/upload'
        });
        const res = await fetch(`/api/admin/base-salaries/${ficheId}/documents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type, nom: f.name, url: blob.url, periode: type === 'Fiche de paie' ? periode : null })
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
    await fetch(`/api/admin/base-salaries/documents/${d.id}`, { method: 'DELETE' });
    charger();
  }

  return (
    <div>
      <div style={{ fontWeight: 700, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 10 }}>
        Documents administratifs ({documents.length})
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 10 }}>
        <div className="field" style={{ margin: 0, minWidth: 220 }}>
          <label>Type de document</label>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES_DOCUMENTS_SALARIE.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        {type === 'Fiche de paie' && (
          <div className="field" style={{ margin: 0 }}>
            <label>Mois de paie</label>
            <input type="month" value={periode} onChange={(e) => setPeriode(e.target.value)} />
          </div>
        )}
        <label className="btn btn-primary btn-sm" style={{ margin: 0, cursor: envoi ? 'wait' : 'pointer', textTransform: 'none', letterSpacing: 0, color: '#fff' }}>
          {envoi ? 'Envoi...' : 'Ajouter un document'}
          <input type="file" accept=".pdf,.doc,.docx,image/*" multiple onChange={ajouter} disabled={envoi} hidden />
        </label>
      </div>
      <div className="small muted" style={{ marginBottom: 10 }}>
        Le salarie voit ses documents dans son espace, sauf la {TYPE_FICHE_COMMERCIALE} (reservee au responsable et aux comptes clients).
      </div>
      {erreur && <div className="alert alert-error">{erreur}</div>}
      {chargement ? (
        <div className="muted small">Chargement...</div>
      ) : documents.length === 0 ? (
        <div className="muted small">Aucun document.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Periode</th>
                <th>Fichier</th>
                <th>Ajoute le</th>
                <th>Visible salarie</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => (
                <tr key={d.id}>
                  <td style={{ fontWeight: 600 }}>{d.type}</td>
                  <td>{libellePeriode(d.periode) || <span className="muted">-</span>}</td>
                  <td style={{ whiteSpace: 'normal' }}>
                    <a href={lienFichier(d.url)} target="_blank" rel="noreferrer">
                      {d.nom || 'Ouvrir'}
                    </a>
                  </td>
                  <td>{String(d.created_at).slice(0, 10).split('-').reverse().join('/')}</td>
                  <td>{d.visible_salarie ? <span className="pill pill-success">Oui</span> : <span className="pill pill-warning">Non</span>}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn btn-danger btn-sm" onClick={() => supprimer(d)}>
                      Supprimer
                    </button>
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
