'use client';

import { useEffect, useMemo, useState } from 'react';
import { Brand } from '../components/Brand';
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
        {donnees && (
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
