'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { Brand } from '../components/Brand';
import BaseSalaries from '../components/BaseSalaries';
import BaseClients from '../components/BaseClients';
import Facturation from '../components/Facturation';
import ComptesClients from '../components/ComptesClients';
import GaleriePhotos from '../components/GaleriePhotos';
import DocumentsSalarie from '../components/DocumentsSalarie';
import TraducteurAdmin, { useLangueAdmin, SelecteurLangueAdmin } from '../components/TraducteurAdmin';
import { POSTES_BOOK, estPosteBook } from '@/lib/postesBook';
import { OPTIONS_PAUSE, libellePause } from '@/lib/pause';
import { cleNom } from '@/lib/nomSalarie';
import { JOURS_SEMAINE, datesRecurrentes, bornesMois } from '@/lib/planningRecurrence';

const MOIS_LABELS = [
  'Janvier', 'Fevrier', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Aout', 'Septembre', 'Octobre', 'Novembre', 'Decembre'
];

function moisCourant() {
  return new Date().toISOString().slice(0, 7);
}

function libelleMois(mois) {
  const [annee, m] = mois.split('-').map(Number);
  return `${MOIS_LABELS[m - 1]} ${annee}`;
}

function decalerMois(mois, delta) {
  const [annee, m] = mois.split('-').map(Number);
  const d = new Date(Date.UTC(annee, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatEuros(valeur) {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(valeur || 0);
}

const ONGLETS = [
  { id: 'vacations', label: 'Vacations' },
  { id: 'employees', label: 'Salaries' },
  { id: 'sites', label: 'Sites' },
  { id: 'postes', label: 'Postes' },
  { id: 'planning', label: 'Planning' },
  { id: 'rapport', label: 'Rapport' },
  { id: 'anomalies', label: 'Anomalies' },
  { id: 'base', label: 'Base de donnees salaries' },
  { id: 'clients', label: 'Clients' },
  { id: 'facturation', label: 'Facturation' },
  { id: 'comptes-clients', label: 'Comptes clients' }
];

// Libelles et styles des types d'anomalies renvoyees par
// /api/admin/anomalies (voir ce fichier pour le detail des regles).
const ANOMALIE_LABELS = {
  poste_12h: 'Poste de 12h+',
  repos_insuffisant: 'Repos < 24h',
  depassement_151h: 'Depassement 151h/mois',
  depassement_170h: 'Depassement 170h/mois'
};

// Total des heures prevues au planning (creneaux "HH:MM"-"HH:MM", un
// creneau de nuit qui finit le lendemain est compte correctement).
function heuresPlanifiees(entrees) {
  let total = 0;
  for (const p of entrees || []) {
    if (!p.heure_debut || !p.heure_fin) continue;
    const [h1, m1] = p.heure_debut.split(':').map(Number);
    const [h2, m2] = p.heure_fin.split(':').map(Number);
    let minutes = h2 * 60 + m2 - (h1 * 60 + m1);
    if (minutes <= 0) minutes += 24 * 60;
    minutes = Math.max(0, minutes - (Number(p.pause_minutes) || 0));
    total += minutes / 60;
  }
  return Math.round(total * 100) / 100;
}

// type : 'travail' ou 'repos' ; recurrence : 'unique' (une date) ou
// 'hebdo' (les jours de semaine coches, entre "du" et "au").
function planEntreeVide(mois) {
  const { du, au } = bornesMois(mois || moisCourant());
  return {
    date: '',
    site_id: '',
    poste_id: '',
    heure_debut: '',
    heure_fin: '',
    pause_minutes: 0,
    note: '',
    type: 'travail',
    recurrence: 'unique',
    jours: [],
    du,
    au,
    // Tant que la periode n'a pas ete modifiee a la main, elle suit le mois
    // affiche en haut de page.
    periodeAuto: true
  };
}

function dateCourte(iso) {
  const [a, m, j] = iso.split('-');
  return `${j}/${m}/${a}`;
}

// Dates couvertes par un creneau du formulaire (une seule, ou toutes celles
// de la recurrence hebdomadaire).
function datesDuCreneau(pe) {
  if (pe.recurrence === 'hebdo') return datesRecurrentes(pe.du, pe.au, pe.jours);
  return pe.date ? [pe.date] : [];
}

export default function AdminPage() {
  const [chargement, setChargement] = useState(true);
  const [connecte, setConnecte] = useState(false);
  const [motDePasse, setMotDePasse] = useState('');
  const [erreurConnexion, setErreurConnexion] = useState('');
  const [connexionEnCours, setConnexionEnCours] = useState(false);

  const [langueAdmin, setLangueAdmin] = useLangueAdmin();
  const [onglet, setOnglet] = useState('vacations');
  const [mois, setMois] = useState(moisCourant());

  const [summary, setSummary] = useState(null);
  const [vacations, setVacations] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [sites, setSites] = useState([]);
  const [postes, setPostes] = useState([]);
  const [filtreEmploye, setFiltreEmploye] = useState('');
  const [filtreSite, setFiltreSite] = useState('');
  const [planning, setPlanning] = useState([]);
  const [anomalies, setAnomalies] = useState([]);
  const [signalements, setSignalements] = useState([]);
  const [reponsesSig, setReponsesSig] = useState({});

  // Numero de la derniere demande de chargement : une reponse arrivee en
  // retard (mois precedent) ne doit pas ecraser celle du mois affiche.
  const derniereDemande = useRef(0);

  const verifierSession = useCallback(async () => {
    const res = await fetch(`/api/admin/summary?mois=${moisCourant()}`);
    setConnecte(res.ok);
    setChargement(false);
  }, []);

  useEffect(() => {
    verifierSession();
  }, [verifierSession]);

  const chargerTout = useCallback(async () => {
    const demande = ++derniereDemande.current;
    const params = new URLSearchParams({ mois });
    if (filtreEmploye) params.set('employee_id', filtreEmploye);
    if (filtreSite) params.set('site_id', filtreSite);

    const [rSummary, rVac, rEmp, rSites, rPostes, rPlanning, rAnomalies] = await Promise.all([
      fetch(`/api/admin/summary?mois=${mois}`),
      fetch(`/api/admin/shifts?${params.toString()}`),
      fetch('/api/admin/employees'),
      fetch('/api/admin/sites'),
      fetch('/api/admin/postes'),
      fetch(`/api/admin/planning?mois=${mois}`),
      fetch(`/api/admin/anomalies?mois=${mois}`)
    ]);
    if (demande !== derniereDemande.current) return; // un autre mois a ete demande entre-temps
    if (rSummary.ok) setSummary(await rSummary.json());
    if (rVac.ok) setVacations((await rVac.json()).vacations);
    if (rEmp.ok) setEmployees((await rEmp.json()).employees);
    if (rSites.ok) setSites((await rSites.json()).sites);
    if (rPostes.ok) setPostes((await rPostes.json()).postes);
    if (rPlanning.ok) setPlanning((await rPlanning.json()).planning);
    if (rAnomalies.ok) {
      const dA = await rAnomalies.json();
      setAnomalies(dA.anomalies);
      setSignalements(dA.signalements || []);
    }
  }, [mois, filtreEmploye, filtreSite]);

  useEffect(() => {
    if (connecte) chargerTout();
  }, [connecte, chargerTout]);

  async function connexion(e) {
    e.preventDefault();
    setErreurConnexion('');
    setConnexionEnCours(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: motDePasse })
      });
      if (!res.ok) {
        const data = await res.json();
        setErreurConnexion(data.erreur || 'Connexion impossible.');
        return;
      }
      setConnecte(true);
    } finally {
      setConnexionEnCours(false);
    }
  }

  async function deconnexion() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setConnecte(false);
  }

  // Traitement d'une alerte client (onglet Anomalies) : la reponse est
  // visible par le client dans son espace.
  async function traiterSignalement(id, statut) {
    const res = await fetch(`/api/admin/signalements/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statut, reponse: statut === 'traite' ? reponsesSig[id] || '' : '' })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      window.alert(d.erreur || 'Operation impossible.');
      return;
    }
    chargerTout();
  }

  async function toggleValide(id, valide) {
    try {
      const res = await fetch(`/api/admin/shifts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valide })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        window.alert(data.erreur || `Changement de statut impossible (erreur ${res.status}). Rechargez la page et reessayez.`);
        return;
      }
    } catch {
      window.alert('Changement de statut impossible : connexion au serveur perdue. Verifiez votre connexion et reessayez.');
      return;
    }
    chargerTout();
  }

  async function supprimerVacation(id) {
    try {
      const res = await fetch(`/api/admin/shifts/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        window.alert(data.erreur || `Suppression impossible (erreur ${res.status}). Rechargez la page et reessayez.`);
        return;
      }
    } catch {
      window.alert('Suppression impossible : connexion au serveur perdue. Verifiez votre connexion et reessayez.');
      return;
    }
    chargerTout();
  }

  // --- Modification des horaires d'une vacation par le responsable ---
  const [editionVacation, setEditionVacation] = useState(null);
  const [heureDebutEdit, setHeureDebutEdit] = useState('');
  const [heureFinEdit, setHeureFinEdit] = useState('');
  const [dateEdit, setDateEdit] = useState('');
  const [pauseEdit, setPauseEdit] = useState(0);
  const [tauxVacEdit, setTauxVacEdit] = useState('');
  const [tauxVacOrigine, setTauxVacOrigine] = useState({ valeur: '', force: false });
  const [siteEdit, setSiteEdit] = useState('');
  const [posteEdit, setPosteEdit] = useState('');
  const [modifVacationEnCours, setModifVacationEnCours] = useState(false);
  const [erreurModifVacation, setErreurModifVacation] = useState('');

  function ouvrirModifVacation(v) {
    setEditionVacation(v.id);
    setHeureDebutEdit(v.heure_debut);
    setHeureFinEdit(v.heure_fin);
    setDateEdit(v.date_iso || '');
    setPauseEdit(Number(v.pause_minutes) || 0);
    setTauxVacEdit(v.taux_horaire != null ? String(Number(v.taux_horaire)) : '');
    setTauxVacOrigine({ valeur: v.taux_horaire != null ? String(Number(v.taux_horaire)) : '', force: !!v.taux_force });
    setSiteEdit(String(v.site_id || ''));
    setPosteEdit(String(v.poste_id || ''));
    setErreurModifVacation('');
  }

  function annulerModifVacation() {
    setEditionVacation(null);
    setErreurModifVacation('');
  }

  async function enregistrerModifVacation(id) {
    setModifVacationEnCours(true);
    setErreurModifVacation('');
    try {
      const res = await fetch(`/api/admin/shifts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heure_debut: heureDebutEdit,
          heure_fin: heureFinEdit,
          shift_date: dateEdit || undefined,
          pause_minutes: pauseEdit,
          // Taux envoye seulement s'il a ete change (taux saisi a la main) ;
          // champ vide sur un taux manuel = retour au taux automatique.
          taux_horaire:
            tauxVacEdit.trim() === ''
              ? tauxVacOrigine.force
                ? null
                : undefined
              : tauxVacEdit.trim() !== tauxVacOrigine.valeur
                ? tauxVacEdit.trim()
                : undefined,
          site_id: siteEdit ? Number(siteEdit) : undefined,
          poste_id: posteEdit ? Number(posteEdit) : undefined
        })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErreurModifVacation(data.erreur || `Modification impossible (erreur ${res.status}).`);
        return;
      }
      setEditionVacation(null);
      chargerTout();
    } catch {
      setErreurModifVacation('Modification impossible : connexion au serveur perdue. Verifiez votre connexion et reessayez.');
    } finally {
      setModifVacationEnCours(false);
    }
  }

  async function exporterExcel(portee) {
    const url = portee === 'mois' ? `/api/admin/export?mois=${mois}` : '/api/admin/export';
    window.location.href = url;
  }

  // --- Salaries ---
  const [nouvNom, setNouvNom] = useState('');
  const [nouvPrenom, setNouvPrenom] = useState('');
  const [nouvCode, setNouvCode] = useState('');
  const [nouvTauxPerso, setNouvTauxPerso] = useState('');
  const [ajoutEnCours, setAjoutEnCours] = useState(false);
  const [codeReset, setCodeReset] = useState({});
  const [tauxEdit, setTauxEdit] = useState({});
  // Date a partir de laquelle une correction de taux reajuste les vacations
  // deja enregistrees (par defaut : 1er jour du mois affiche).
  const [depuisReajust, setDepuisReajust] = useState('');
  const [tauxSiteEdit, setTauxSiteEdit] = useState({});
  const [nomEdit, setNomEdit] = useState({});
  const [prenomEdit, setPrenomEdit] = useState({});
  const [editionOuverte, setEditionOuverte] = useState(null);
  const [datesOuverte, setDatesOuverte] = useState(null);
  const [dateEntreeEdit, setDateEntreeEdit] = useState({});
  const [dateSortieEdit, setDateSortieEdit] = useState({});
  const [bookOuvert, setBookOuvert] = useState(null);
  const [docsOuvert, setDocsOuvert] = useState(null);

  // Salarie sans fiche dans la base : on lui cree sa fiche pour pouvoir y
  // deposer ses documents administratifs.
  async function creerFicheDocuments(e) {
    const res = await fetch(`/api/admin/employees/${e.id}/fiche`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poste: null })
    });
    if (res.ok) chargerTout();
  }
  const [bookPoste, setBookPoste] = useState(POSTES_BOOK[0]);

  // Salarie sans fiche dans la base : on lui cree sa fiche (avec le poste
  // choisi) pour pouvoir deposer son book photos.
  async function creerFicheBook(e) {
    const res = await fetch(`/api/admin/employees/${e.id}/fiche`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poste: bookPoste })
    });
    if (res.ok) chargerTout();
  }

  const [empMessage, setEmpMessage] = useState(null);
  const [fusionCible, setFusionCible] = useState({}); // cle nom -> id du compte garde
  const [fusionEnCours, setFusionEnCours] = useState(false);

  async function ajouterEmploye(e, forcer = false) {
    e?.preventDefault?.();
    setAjoutEnCours(true);
    setEmpMessage(null);
    try {
      const res = await fetch('/api/admin/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nom: nouvNom,
          prenom: nouvPrenom,
          code: nouvCode,
          taux_horaire: nouvTauxPerso,
          forcer
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.code === 'doublon') {
        const x = data.existant;
        const ok = window.confirm(
          `Un compte existe deja pour ${x.prenom || ''} ${x.nom} (${x.actif ? 'actif' : 'inactif'}). Pour un salarie qui revient, reactivez plutot ce compte (Activer + Reinitialiser le code) : il garde tout son historique. Creer quand meme un second compte (homonyme) ?`
        );
        if (ok) await ajouterEmploye(null, true);
        else setEmpMessage({ type: 'error', texte: 'Compte non cree : reactivez le compte existant dans la liste ci-dessous.' });
        return;
      }
      if (!res.ok) {
        setEmpMessage({ type: 'error', texte: data.erreur || 'Ajout impossible.' });
        return;
      }
      setNouvNom('');
      setNouvPrenom('');
      setNouvCode('');
      setNouvTauxPerso('');
      chargerTout();
    } finally {
      setAjoutEnCours(false);
    }
  }

  // Comptes en double : meme nom + prenom (salarie parti puis revenu).
  function groupesDoublons() {
    const groupes = new Map();
    for (const e of employees) {
      const cle = cleNom(e.nom, e.prenom);
      if (!groupes.has(cle)) groupes.set(cle, []);
      groupes.get(cle).push(e);
    }
    return [...groupes.entries()].filter(([, liste]) => liste.length > 1);
  }

  // Compte garde par defaut : le compte actif le plus recent.
  function cibleParDefaut(liste) {
    const tries = [...liste].sort(
      (a, b) => Number(b.actif) - Number(a.actif) || String(b.created_at).localeCompare(String(a.created_at))
    );
    return tries[0].id;
  }

  async function fusionner(cle, liste) {
    const cibleId = Number(fusionCible[cle] ?? cibleParDefaut(liste));
    const cible = liste.find((x) => x.id === cibleId);
    const autres = liste.filter((x) => x.id !== cibleId);
    const nom = `${cible.prenom || ''} ${cible.nom}`.trim();
    const ok = window.confirm(
      `Fusionner les ${liste.length} comptes de ${nom} ? Toutes les vacations et tout le planning seront regroupes sur le compte garde, qui conserve son code de connexion. Les autres comptes seront supprimes.`
    );
    if (!ok) return;
    setFusionEnCours(true);
    setEmpMessage(null);
    try {
      let vacations = 0;
      for (const a of autres) {
        const res = await fetch(`/api/admin/employees/${cibleId}/fusionner`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source_id: a.id })
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          setEmpMessage({ type: 'error', texte: d.erreur || 'Fusion impossible.' });
          return;
        }
        vacations += d.vacations || 0;
      }
      setEmpMessage({ type: 'success', texte: `Comptes de ${nom} fusionnes : ${vacations} vacation(s) regroupee(s).` });
      await chargerTout();
    } finally {
      setFusionEnCours(false);
    }
  }

  // Affectations d'un salarie (sites / postes sur lesquels il peut pointer).
  // { id, sites: [ids], postes: [ids] } ; listes vides = acces a tous.
  const [affectation, setAffectation] = useState(null);
  const [affEnCours, setAffEnCours] = useState(false);

  function ouvrirAffectations(e) {
    setEmpMessage(null);
    if (affectation?.id === e.id) {
      setAffectation(null);
      return;
    }
    setAffectation({ id: e.id, sites: [...(e.site_ids || [])], postes: [...(e.poste_ids || [])] });
  }

  function basculerAffectation(champ, id) {
    setAffectation((a) => ({
      ...a,
      [champ]: a[champ].includes(id) ? a[champ].filter((x) => x !== id) : [...a[champ], id]
    }));
  }

  async function enregistrerAffectations(e) {
    setAffEnCours(true);
    try {
      const res = await fetch(`/api/admin/employees/${e.id}/affectations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ site_ids: affectation.sites, poste_ids: affectation.postes })
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setEmpMessage({ type: 'error', texte: d.erreur || 'Enregistrement impossible.' });
        return;
      }
      setEmpMessage({ type: 'success', texte: `Sites et postes de ${nomComplet(e)} enregistres.` });
      setAffectation(null);
      await chargerTout();
    } finally {
      setAffEnCours(false);
    }
  }

  // Resume des affectations affiche sous le nom du salarie.
  function resumeAffectations(e) {
    const s = (e.site_ids || []).map((id) => sites.find((x) => x.id === id)?.nom).filter(Boolean);
    const p = (e.poste_ids || []).map((id) => postes.find((x) => x.id === id)?.nom).filter(Boolean);
    return { sites: s, postes: p };
  }

  // Fusion manuelle de deux comptes dont les noms different (ex. nom abrege
  // "MISTSEN." et nom complet "MISTSENKO").
  // { id: compte de la ligne, autreId, garderId, nomDe } (nomDe : id du
  // compte dont on garde le nom et le prenom)
  const [fusionManuelle, setFusionManuelle] = useState(null);

  function nomComplet(x) {
    return x ? `${x.prenom || ''} ${x.nom}`.trim() : '';
  }

  function choisirAutreCompte(autreId) {
    setFusionManuelle((f) => {
      const a = employees.find((x) => x.id === f.id);
      const b = employees.find((x) => x.id === Number(autreId));
      if (!b) return { ...f, autreId: '', garderId: null, nomDe: null };
      const garderId = cibleParDefaut([a, b]);
      // Par defaut on garde le nom le plus long (le plus complet).
      const nomDe = nomComplet(b).length > nomComplet(a).length ? b.id : a.id;
      return { ...f, autreId: b.id, garderId, nomDe };
    });
  }

  async function fusionnerManuellement() {
    const f = fusionManuelle;
    if (!f?.autreId) return;
    const cible = employees.find((x) => x.id === f.garderId);
    const source = employees.find((x) => x.id === (f.garderId === f.id ? f.autreId : f.id));
    const nomSource = employees.find((x) => x.id === f.nomDe) || cible;
    const ok = window.confirm(
      `Fusionner ${nomComplet(source)} dans ${nomComplet(cible)} ? Toutes les vacations et tout le planning seront regroupes sur le compte garde, qui conserve son code de connexion. L'autre compte sera supprime. Nom conserve : ${nomComplet(nomSource)}.`
    );
    if (!ok) return;
    setFusionEnCours(true);
    setEmpMessage(null);
    try {
      const res = await fetch(`/api/admin/employees/${cible.id}/fusionner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_id: source.id })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEmpMessage({ type: 'error', texte: d.erreur || 'Fusion impossible.' });
        return;
      }
      if (nomSource.id !== cible.id) {
        await fetch(`/api/admin/employees/${cible.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nom: nomSource.nom, prenom: nomSource.prenom || '' })
        });
      }
      setEmpMessage({
        type: 'success',
        texte: `Comptes de ${nomComplet(nomSource)} fusionnes : ${d.vacations || 0} vacation(s) regroupee(s).`
      });
      setFusionManuelle(null);
      await chargerTout();
    } finally {
      setFusionEnCours(false);
    }
  }

  async function toggleEmployeActif(id, actif) {
    await fetch(`/api/admin/employees/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actif })
    });
    chargerTout();
  }

  async function reinitialiserCode(id) {
    const nouveauCode = codeReset[id];
    if (!nouveauCode || nouveauCode.length < 4) return;
    await fetch(`/api/admin/employees/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nouveauCode })
    });
    setCodeReset((c) => ({ ...c, [id]: '' }));
    chargerTout();
  }

  async function enregistrerTauxPerso(id) {
    const valeurBrute = tauxEdit[id];
    // Champ vide envoye explicitement => efface le taux personnel (le
    // poste refait foi). Sinon on envoie le nombre saisi.
    const tauxHoraire = valeurBrute === undefined || valeurBrute === '' ? null : valeurBrute;
    const res = await fetch(`/api/admin/employees/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tauxHoraire, recalculerDepuis: depuisReajust || `${mois}-01` })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setEmpMessage({ type: 'error', texte: d.erreur || 'Taux non enregistre.' });
      return;
    }
    setEmpMessage({ type: 'success', texte: `Taux enregistre : ${d.reajustees || 0} vacation(s) reajustee(s).` });
    setTauxEdit((c) => ({ ...c, [id]: undefined }));
    chargerTout();
  }

  // Taux du salarie sur un site (null = retirer) + reajustement des
  // vacations deja faites sur ce site depuis la date choisie.
  async function enregistrerTauxSite(e, siteId, retirer) {
    const cle = `${e.id}_${siteId}`;
    const valeur = retirer ? null : tauxSiteEdit[cle] ?? (e.taux_sites || []).find((t) => t.site_id === siteId)?.taux ?? '';
    const res = await fetch(`/api/admin/employees/${e.id}/taux-sites`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: siteId,
        taux_horaire: valeur === '' ? null : valeur,
        recalculer_depuis: depuisReajust || `${mois}-01`
      })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setEmpMessage({ type: 'error', texte: d.erreur || 'Taux non enregistre.' });
      return;
    }
    setEmpMessage({ type: 'success', texte: `Taux enregistre : ${d.reajustees || 0} vacation(s) reajustee(s).` });
    setTauxSiteEdit((c) => ({ ...c, [cle]: undefined }));
    chargerTout();
  }

  function ouvrirEditionNom(employe) {
    setEditionOuverte((courant) => (courant === employe.id ? null : employe.id));
    setNomEdit((c) => ({ ...c, [employe.id]: employe.nom }));
    setPrenomEdit((c) => ({ ...c, [employe.id]: employe.prenom || '' }));
  }

  async function enregistrerNomPrenom(id) {
    const nom = (nomEdit[id] || '').trim();
    if (!nom) return;
    await fetch(`/api/admin/employees/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom, prenom: (prenomEdit[id] || '').trim() || null })
    });
    setEditionOuverte(null);
    chargerTout();
  }

  async function supprimerEmploye(id, libelle) {
    const confirme = window.confirm(
      `Supprimer definitivement ${libelle} ?\n\nCela supprime aussi toutes ses vacations enregistrees (irreversible). Pour une simple erreur de saisie, preferez plutot corriger le nom ou desactiver le compte.`
    );
    if (!confirme) return;
    await fetch(`/api/admin/employees/${id}`, { method: 'DELETE' });
    chargerTout();
  }

  // --- Dates d'entree / de sortie ---
  function ouvrirDates(employe) {
    setDatesOuverte((courant) => (courant === employe.id ? null : employe.id));
    setDateEntreeEdit((c) => ({
      ...c,
      [employe.id]: employe.date_entree ? String(employe.date_entree).slice(0, 10) : ''
    }));
    setDateSortieEdit((c) => ({
      ...c,
      [employe.id]: employe.date_sortie ? String(employe.date_sortie).slice(0, 10) : ''
    }));
  }

  async function enregistrerDates(id) {
    await fetch(`/api/admin/employees/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dates: {
          entree: dateEntreeEdit[id] || null,
          sortie: dateSortieEdit[id] || null
        }
      })
    });
    setDatesOuverte(null);
    chargerTout();
  }

  function formatDateFr(iso) {
    if (!iso) return '';
    const [a, m, j] = String(iso).slice(0, 10).split('-');
    return `${j}/${m}/${a}`;
  }

  // --- Rapport (tableau croise mois x site pour un salarie) ---
  const [rapportEmploye, setRapportEmploye] = useState('');
  const [rapportData, setRapportData] = useState(null);
  const [rapportChargement, setRapportChargement] = useState(false);

  useEffect(() => {
    if (!rapportEmploye) {
      setRapportData(null);
      return;
    }
    setRapportChargement(true);
    fetch(`/api/admin/reports/employee?employee_id=${rapportEmploye}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setRapportData(data))
      .finally(() => setRapportChargement(false));
  }, [rapportEmploye]);

  // --- Sites ---
  const [nouvSite, setNouvSite] = useState('');
  const [siteMessage, setSiteMessage] = useState(null);
  const [siteEdition, setSiteEdition] = useState(null); // { id, nom }
  async function ajouterSite(e) {
    e.preventDefault();
    setSiteMessage(null);
    const res = await fetch('/api/admin/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom: nouvSite })
    });
    if (res.ok) {
      setNouvSite('');
      chargerTout();
    } else {
      const d = await res.json().catch(() => ({}));
      setSiteMessage({ type: 'error', texte: d.erreur || 'Ajout impossible.' });
    }
  }
  async function enregistrerSite(e) {
    e.preventDefault();
    const res = await fetch(`/api/admin/sites/${siteEdition.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom: siteEdition.nom })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSiteMessage({ type: 'error', texte: d.erreur || 'Modification impossible.' });
      return;
    }
    setSiteMessage({ type: 'success', texte: 'Site modifie.' });
    setSiteEdition(null);
    chargerTout();
  }
  async function toggleSiteActif(id, actif) {
    await fetch(`/api/admin/sites/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actif })
    });
    chargerTout();
  }
  async function supprimerSite(id) {
    setSiteMessage(null);
    const res = await fetch(`/api/admin/sites/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setSiteMessage({ type: 'error', texte: d.erreur || 'Suppression impossible.' });
    }
    chargerTout();
  }

  // --- Postes ---
  const [nouvPoste, setNouvPoste] = useState('');
  const [nouvTaux, setNouvTaux] = useState('');
  const [posteMessage, setPosteMessage] = useState(null);
  const [posteEdition, setPosteEdition] = useState(null); // { id, nom, taux_horaire }
  async function ajouterPoste(e) {
    e.preventDefault();
    setPosteMessage(null);
    const res = await fetch('/api/admin/postes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom: nouvPoste, taux_horaire: nouvTaux })
    });
    if (res.ok) {
      setNouvPoste('');
      setNouvTaux('');
      chargerTout();
    } else {
      const d = await res.json().catch(() => ({}));
      setPosteMessage({ type: 'error', texte: d.erreur || 'Ajout impossible.' });
    }
  }
  async function enregistrerPoste(e) {
    e.preventDefault();
    const res = await fetch(`/api/admin/postes/${posteEdition.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nom: posteEdition.nom,
        taux_horaire: posteEdition.taux_horaire,
        recalculer_depuis: posteEdition.depuis || null
      })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setPosteMessage({ type: 'error', texte: d.erreur || 'Modification impossible.' });
      return;
    }
    setPosteMessage({
      type: 'success',
      texte: posteEdition.depuis
        ? `Poste modifie : ${d.reajustees || 0} vacation(s) reajustee(s) au nouveau taux.`
        : 'Poste modifie. Un nouveau taux horaire s\'applique aux vacations saisies a partir de maintenant.'
    });
    setPosteEdition(null);
    chargerTout();
  }
  async function togglePosteActif(id, actif) {
    await fetch(`/api/admin/postes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actif })
    });
    chargerTout();
  }
  async function supprimerPoste(id) {
    setPosteMessage(null);
    const res = await fetch(`/api/admin/postes/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setPosteMessage({ type: 'error', texte: d.erreur || 'Suppression impossible.' });
    }
    chargerTout();
  }

  // --- Planning (envoi previsionnel aux salaries) ---
  const [planEmployeIds, setPlanEmployeIds] = useState([]);
  const [planEntrees, setPlanEntrees] = useState([planEntreeVide()]);
  const [planEnvoiEnCours, setPlanEnvoiEnCours] = useState(false);
  const [planMessage, setPlanMessage] = useState(null);

  function togglePlanEmploye(id) {
    setPlanEmployeIds((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  function togglePlanTousEmployes() {
    const actifs = employees.filter((e) => e.actif).map((e) => e.id);
    setPlanEmployeIds((c) => (c.length === actifs.length ? [] : actifs));
  }

  function majPlanEntree(index, champ, valeur) {
    setPlanEntrees((prev) =>
      prev.map((e, i) =>
        i === index ? { ...e, [champ]: valeur, ...(champ === 'du' || champ === 'au' ? { periodeAuto: false } : {}) } : e
      )
    );
  }

  // Changement de mois : les periodes non modifiees a la main suivent.
  useEffect(() => {
    setPlanEntrees((prev) => prev.map((pe) => (pe.periodeAuto ? { ...pe, ...bornesMois(mois) } : pe)));
  }, [mois]);

  function ajouterPlanEntree() {
    setPlanEntrees((prev) => (prev.length >= 31 ? prev : [...prev, planEntreeVide(mois)]));
  }

  function retirerPlanEntree(index) {
    setPlanEntrees((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function envoyerPlanning(e) {
    e.preventDefault();
    setPlanMessage(null);
    if (planEmployeIds.length === 0) {
      setPlanMessage({ type: 'error', texte: 'Choisissez au moins un salarie.' });
      return;
    }
    // Recurrences depliees en une entree par date.
    const entries = [];
    for (const [i, pe] of planEntrees.entries()) {
      const dates = datesDuCreneau(pe);
      if (pe.recurrence === 'hebdo' && pe.jours.length === 0) {
        setPlanMessage({ type: 'error', texte: `Creneau ${i + 1} : cochez au moins un jour de la semaine.` });
        return;
      }
      if (dates.length === 0) {
        setPlanMessage({ type: 'error', texte: `Creneau ${i + 1} : aucune date (verifiez la periode).` });
        return;
      }
      for (const date of dates) {
        entries.push({
          date,
          type: pe.type,
          siteId: pe.type === 'repos' ? null : pe.site_id,
          posteId: pe.type === 'repos' ? null : pe.poste_id || null,
          heureDebut: pe.type === 'repos' ? null : pe.heure_debut,
          heureFin: pe.type === 'repos' ? null : pe.heure_fin,
          pauseMinutes: pe.type === 'repos' ? 0 : Number(pe.pause_minutes) || 0,
          note: pe.note
        });
      }
    }
    setPlanEnvoiEnCours(true);
    try {
      const res = await fetch('/api/admin/planning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeIds: planEmployeIds, entries })
      });
      const data = await res.json();
      if (!res.ok) {
        setPlanMessage({ type: 'error', texte: data.erreur || 'Erreur lors de l’envoi.' });
        return;
      }
      const moisTouches = [...new Set(entries.map((x) => x.date.slice(0, 7)))].sort();
      setPlanMessage({
        type: 'success',
        texte: `Planning envoye : ${data.creees} creneau(x) cree(s) (${moisTouches.map((m) => libelleMois(m)).join(', ')}).`
      });
      setPlanEntrees([planEntreeVide(mois)]);
      setPlanEmployeIds([]);
      chargerTout();
    } finally {
      setPlanEnvoiEnCours(false);
    }
  }

  async function supprimerPlanEntree(id) {
    await fetch(`/api/admin/planning/${id}`, { method: 'DELETE' });
    chargerTout();
  }

  async function effacerPlanningEmploye(employeeId, libelle) {
    const confirme = window.confirm(`Effacer tout le planning de ${libelle} pour ${libelleMois(mois)} ?`);
    if (!confirme) return;
    await fetch(`/api/admin/planning?employee_id=${employeeId}&mois=${mois}`, { method: 'DELETE' });
    chargerTout();
  }

  // Regroupe la liste plate `planning` (deja triee par salarie/date cote API) par salarie.
  function planningParEmploye() {
    const groupes = new Map();
    for (const p of planning) {
      if (!groupes.has(p.employee_id)) {
        groupes.set(p.employee_id, { employeeId: p.employee_id, nom: p.nom, prenom: p.prenom, entrees: [] });
      }
      groupes.get(p.employee_id).entrees.push(p);
    }
    return Array.from(groupes.values());
  }

  // Resume du mois affiche uniquement (jamais celui d'un autre mois).
  const resume = summary && summary.mois === mois ? summary : null;

  if (chargement) {
    return (
      <div className="page">
        <div className="center-loading">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  if (!connecte) {
    return (
      <div className="page">
        <div className="auth-wrap">
          <TraducteurAdmin langue={langueAdmin} />
          <div className="auth-card">
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
              <SelecteurLangueAdmin langue={langueAdmin} onChange={setLangueAdmin} sombre />
            </div>
            <div className="auth-brand">
              <Brand subtitle="Espace responsable" />
            </div>
            {erreurConnexion && <div className="alert alert-error">{erreurConnexion}</div>}
            <form onSubmit={connexion}>
              <div className="field">
                <label htmlFor="pwd">Mot de passe</label>
                <input
                  id="pwd"
                  type="password"
                  value={motDePasse}
                  onChange={(e) => setMotDePasse(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              <button className="btn btn-primary btn-block" type="submit" disabled={connexionEnCours}>
                {connexionEnCours ? 'Connexion...' : 'Se connecter'}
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
          <Brand subtitle="Espace responsable" />
          <TraducteurAdmin langue={langueAdmin} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SelecteurLangueAdmin langue={langueAdmin} onChange={setLangueAdmin} sombre />
            <button className="btn btn-ghost" onClick={deconnexion}>
              Deconnexion
            </button>
          </div>
        </div>
      </div>

      <div className="shell section-gap">
        <div className="flex-between">
          <div className="tabs" style={{ flex: 1 }}>
            {ONGLETS.map((o) => (
              <div
                key={o.id}
                className={`tab ${onglet === o.id ? 'active' : ''}`}
                onClick={() => setOnglet(o.id)}
              >
                {o.label}
                {o.id === 'anomalies' && anomalies.length + signalements.filter((x) => x.statut === 'ouvert').length > 0 && (
                  <span className="pill pill-danger" style={{ marginLeft: 6 }}>
                    {anomalies.length + signalements.filter((x) => x.statut === 'ouvert').length}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex-between">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setMois((m) => decalerMois(m, -1))}>
              &larr;
            </button>
            <div style={{ fontWeight: 700 }}>{libelleMois(mois)}</div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setMois((m) => decalerMois(m, 1))}
              disabled={mois >= decalerMois(moisCourant(), 12)}
            >
              &rarr;
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => exporterExcel('mois')}>
              Exporter le mois (Excel)
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => exporterExcel('tout')}>
              Tout l&apos;historique
            </button>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat">
            <div className="stat-label">Heures ({libelleMois(mois)})</div>
            <div className="stat-value">{(resume?.totalGeneral?.heures || 0).toFixed(1)} h</div>
            {heuresPlanifiees(planning) > 0 && (
              <div className="muted small" style={{ marginTop: 4 }}>
                Prevu au planning : {heuresPlanifiees(planning).toFixed(1)} h
              </div>
            )}
          </div>
          <div className="stat">
            <div className="stat-label">Montant total</div>
            <div className="stat-value accent">{formatEuros(resume?.totalGeneral?.montant)}</div>
          </div>
          <div className="stat">
            <div className="stat-label">Salaries actifs</div>
            <div className="stat-value">{resume?.parEmploye?.length || 0}</div>
          </div>
        </div>

        {onglet === 'vacations' && (
          <>
            <div className="card">
              <div className="card-title">Recap par salarie</div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Salarie</th>
                      <th>Vacations</th>
                      <th>Heures</th>
                      <th>Montant</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(resume?.parEmploye || []).map((e) => (
                      <tr key={e.employeeId}>
                        <td>{e.prenom ? `${e.prenom} ${e.nom}` : e.nom}</td>
                        <td>{e.nbVacations}</td>
                        <td>{e.totalHeures.toFixed(2)} h</td>
                        <td>{formatEuros(e.totalMontant)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-title">Recap par site</div>
              {(resume?.parSite || []).length === 0 ? (
                <div className="empty-state">Aucune vacation enregistree ce mois-ci.</div>
              ) : (
                <div className="scroll-zone">
                {(resume?.parSite || []).map((site) => (
                  <div key={site.siteId} style={{ marginBottom: 18 }}>
                    <div className="flex-between" style={{ marginBottom: 8 }}>
                      <div style={{ fontWeight: 600 }}>{site.nom}</div>
                      <div style={{ display: 'flex', gap: 16, fontSize: 14 }}>
                        <span>{site.totalHeures.toFixed(2)} h</span>
                        <span className="accent">{formatEuros(site.totalMontant)}</span>
                      </div>
                    </div>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Salarie</th>
                            <th>Heures</th>
                            <th>Montant</th>
                          </tr>
                        </thead>
                        <tbody>
                          {site.parEmploye.map((e) => (
                            <tr key={e.employeeId}>
                              <td>{e.prenom ? `${e.prenom} ${e.nom}` : e.nom}</td>
                              <td>{e.totalHeures.toFixed(2)} h</td>
                              <td>{formatEuros(e.totalMontant)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
                </div>
              )}
            </div>

            <div className="card">
              <div className="flex-between" style={{ marginBottom: 14 }}>
                <div className="card-title" style={{ margin: 0 }}>
                  Detail des vacations
                </div>
                <div className="row" style={{ maxWidth: 420, gap: 8 }}>
                  <select value={filtreEmploye} onChange={(e) => setFiltreEmploye(e.target.value)}>
                    <option value="">Tous les salaries</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nom}
                      </option>
                    ))}
                  </select>
                  <select value={filtreSite} onChange={(e) => setFiltreSite(e.target.value)}>
                    <option value="">Tous les sites</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nom}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {vacations.length === 0 ? (
                <div className="empty-state">Aucune vacation pour ces filtres.</div>
              ) : (
                <div className="list">
                  {vacations.map((v) => (
                    <div className="list-row" key={v.id} style={{ flexWrap: 'wrap' }}>
                      <div className="list-row-main">
                        <div className="list-row-title">
                          {v.prenom ? `${v.prenom} ${v.nom}` : v.nom} &middot;{' '}
                          {new Date(v.shift_date).toLocaleDateString('fr-FR')}
                        </div>
                        <div className="list-row-sub">
                          {v.site} &middot; {v.poste} &middot; {v.heure_debut}&ndash;{v.heure_fin} &middot;{' '}
                          {v.pause_minutes > 0 && (
                            <>
                              <span>pause</span> {libellePause(v.pause_minutes)} &middot;{' '}
                            </>
                          )}
                          {Number(v.duree_heures).toFixed(2)} h
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div className="list-row-amount">{formatEuros(v.montant)}</div>
                        {/* Deux pastilles distinctes : "Modifie" (horaires corriges par le
                            responsable) ET le statut de validation, toujours visible. */}
                        {v.alertes_client > 0 && (
                          <span
                            className="pill pill-danger"
                            style={{ cursor: 'pointer' }}
                            title={v.alertes_detail || ''}
                            onClick={() => setOnglet('anomalies')}
                          >
                            Alerte Client remontee
                          </span>
                        )}
                        {v.taux_force && (
                          <span className="pill pill-info" title={`${formatEuros(v.taux_horaire)}/h`}>
                            Taux manuel
                          </span>
                        )}
                        {v.modifie_par_manager && (
                          <span className="pill pill-danger" title="Horaires corriges par le responsable">
                            Modifie
                          </span>
                        )}
                        <span
                          className={`pill ${v.valide ? 'pill-success' : 'pill-warning'}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => toggleValide(v.id, !v.valide)}
                          title="Cliquer pour changer le statut de validation"
                        >
                          {v.valide ? 'Validee' : 'En attente'}
                        </span>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => (editionVacation === v.id ? annulerModifVacation() : ouvrirModifVacation(v))}
                        >
                          {editionVacation === v.id ? 'Annuler' : 'Modifier'}
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => supprimerVacation(v.id)}>
                          &times;
                        </button>
                      </div>

                      {editionVacation === v.id && (
                        <div
                          style={{
                            width: '100%',
                            marginTop: 10,
                            paddingTop: 10,
                            borderTop: '1px solid var(--border)',
                            display: 'flex',
                            alignItems: 'flex-end',
                            gap: 12,
                            flexWrap: 'wrap'
                          }}
                        >
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Date</label>
                            <input type="date" value={dateEdit} onChange={(e) => setDateEdit(e.target.value)} />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Site</label>
                            <select value={siteEdit} onChange={(e) => setSiteEdit(e.target.value)}>
                              {sites
                                .filter((st) => st.actif !== false || String(st.id) === String(v.site_id))
                                .map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.nom}
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Poste</label>
                            <select value={posteEdit} onChange={(e) => setPosteEdit(e.target.value)}>
                              {postes
                                .filter((po) => po.actif !== false || String(po.id) === String(v.poste_id))
                                .map((po) => (
                                  <option key={po.id} value={po.id}>
                                    {po.nom}
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Debut</label>
                            <input
                              type="time"
                              value={heureDebutEdit}
                              onChange={(e) => setHeureDebutEdit(e.target.value)}
                            />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Fin</label>
                            <input type="time" value={heureFinEdit} onChange={(e) => setHeureFinEdit(e.target.value)} />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Pause</label>
                            <select value={pauseEdit} onChange={(e) => setPauseEdit(Number(e.target.value))}>
                              {OPTIONS_PAUSE.map((m) => (
                                <option key={m} value={m}>
                                  {m === 0 ? 'Aucune' : libellePause(m)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>Taux (EUR/h)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              style={{ width: 110 }}
                              title="Vide = taux automatique (site, taux perso ou poste)"
                              placeholder="Automatique"
                              value={tauxVacEdit}
                              onChange={(e) => setTauxVacEdit(e.target.value)}
                            />
                          </div>
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={modifVacationEnCours}
                            onClick={() => enregistrerModifVacation(v.id)}
                          >
                            {modifVacationEnCours ? 'Enregistrement...' : 'Enregistrer'}
                          </button>
                          {erreurModifVacation && (
                            <div className="alert alert-error" style={{ margin: 0, padding: '6px 10px' }}>
                              {erreurModifVacation}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {onglet === 'employees' && (
          <div className="card">
            {groupesDoublons().length > 0 && (
              <div className="entry" style={{ marginBottom: 18, borderColor: 'var(--warning)', background: 'var(--warning-bg)' }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Comptes en double a fusionner</div>
                <div className="small muted" style={{ marginBottom: 12 }}>
                  Ces salaries ont plusieurs comptes (meme nom et prenom), par exemple apres un depart puis un retour. Leur
                  espace salarie n&apos;affiche alors qu&apos;une partie de leur historique. Choisissez le compte a garder (il
                  conserve son code de connexion), puis fusionnez.
                </div>
                {groupesDoublons().map(([cle, liste]) => {
                  const choisi = Number(fusionCible[cle] ?? cibleParDefaut(liste));
                  return (
                    <div key={cle} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 12, marginBottom: 10 }}>
                      <div style={{ fontWeight: 600, marginBottom: 8 }}>
                        {liste[0].prenom ? `${liste[0].prenom} ${liste[0].nom}` : liste[0].nom} &middot; {liste.length} comptes
                      </div>
                      {liste.map((x) => (
                        <label
                          key={x.id}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, textTransform: 'none', letterSpacing: 0, fontSize: 13.5, fontWeight: 500, color: 'var(--text)', cursor: 'pointer', marginBottom: 6 }}
                        >
                          <input
                            type="radio"
                            name={`fusion-${cle}`}
                            checked={choisi === x.id}
                            onChange={() => setFusionCible((c) => ({ ...c, [cle]: x.id }))}
                          />
                          <span className={`pill ${x.actif ? 'pill-success' : 'pill-danger'}`}>{x.actif ? 'Actif' : 'Inactif'}</span>
                          <span>
                            Cree le {formatDateFr(x.created_at)} &middot; {x.nb_vacations || 0} vacation(s)
                            {x.derniere_vacation && <> &middot; derniere le {formatDateFr(x.derniere_vacation)}</>}
                            {x.date_sortie && <> &middot; sortie {formatDateFr(x.date_sortie)}</>}
                          </span>
                          {choisi === x.id && <span className="pill pill-info">Compte garde</span>}
                        </label>
                      ))}
                      <button className="btn btn-primary btn-sm" style={{ marginTop: 6 }} disabled={fusionEnCours} onClick={() => fusionner(cle, liste)}>
                        {fusionEnCours ? 'Fusion...' : 'Fusionner ces comptes'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {empMessage && (
              <div className={`alert ${empMessage.type === 'error' ? 'alert-error' : 'alert-success'}`}>{empMessage.texte}</div>
            )}
            <div className="card-title">Ajouter un salarie</div>
            <form onSubmit={ajouterEmploye}>
              <div className="row">
                <div className="field">
                  <label>Nom</label>
                  <input type="text" value={nouvNom} onChange={(e) => setNouvNom(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Prenom</label>
                  <input type="text" value={nouvPrenom} onChange={(e) => setNouvPrenom(e.target.value)} />
                </div>
                <div className="field">
                  <label>Code (4 car. min.)</label>
                  <input type="text" value={nouvCode} onChange={(e) => setNouvCode(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Taux horaire perso (optionnel)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Taux du poste par defaut"
                    value={nouvTauxPerso}
                    onChange={(e) => setNouvTauxPerso(e.target.value)}
                  />
                </div>
              </div>
              <button className="btn btn-primary" type="submit" disabled={ajoutEnCours}>
                Ajouter
              </button>
            </form>

            <div style={{ marginTop: 22 }}>
              <div className="list">
                {employees.map((e) => (
                  <div key={e.id}>
                    <div className="list-row">
                      <div className="list-row-main">
                        <div className="list-row-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {e.fiche_photo_url && (
                            <img
                              src={`/api/admin/base-salaries/fichier?url=${encodeURIComponent(e.fiche_photo_url)}`}
                              alt=""
                              style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                            />
                          )}
                          {e.prenom ? `${e.prenom} ${e.nom}` : e.nom}
                        </div>
                        <div className="list-row-sub">
                          {e.fiche_poste && <span style={{ marginRight: 8 }}>{e.fiche_poste} ·</span>}
                          {e.actif ? 'Actif' : 'Inactif'}
                          {(() => {
                            const r = resumeAffectations(e);
                            return (
                              <>
                                <span className="pill pill-info" style={{ marginLeft: 8, textTransform: 'none', letterSpacing: 0 }} title={r.sites.join(', ')}>
                                  {r.sites.length ? `${r.sites.length} site(s)` : 'Tous les sites'}
                                </span>
                                <span className="pill pill-info" style={{ marginLeft: 6, textTransform: 'none', letterSpacing: 0 }} title={r.postes.join(', ')}>
                                  {r.postes.length ? `${r.postes.length} poste(s)` : 'Tous les postes'}
                                </span>
                              </>
                            );
                          })()}
                          {e.taux_horaire != null && (
                            <span className="pill pill-success" style={{ marginLeft: 8 }}>
                              {formatEuros(e.taux_horaire)}/h perso
                            </span>
                          )}
                          {(e.taux_sites || []).length > 0 && (
                            <span
                              className="pill pill-success"
                              style={{ marginLeft: 8, textTransform: 'none', letterSpacing: 0 }}
                              title={(e.taux_sites || [])
                                .map((t) => `${sites.find((st) => st.id === t.site_id)?.nom || '?'} : ${formatEuros(t.taux)}/h`)
                                .join(' | ')}
                            >
                              {e.taux_sites.length} taux par site
                            </span>
                          )}
                          {e.date_entree && (
                            <span className="pill pill-warning" style={{ marginLeft: 8 }}>
                              Entree {formatDateFr(e.date_entree)}
                            </span>
                          )}
                          {e.date_sortie && (
                            <span className="pill pill-danger" style={{ marginLeft: 8 }}>
                              Sortie {formatDateFr(e.date_sortie)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Taux perso"
                          style={{ width: 110 }}
                          value={tauxEdit[e.id] ?? (e.taux_horaire != null ? String(e.taux_horaire) : '')}
                          onChange={(ev) => setTauxEdit((c) => ({ ...c, [e.id]: ev.target.value }))}
                        />
                        <input
                          type="date"
                          title="Reajuster les vacations deja faites depuis le"
                          style={{ width: 140 }}
                          value={depuisReajust || `${mois}-01`}
                          onChange={(ev) => setDepuisReajust(ev.target.value)}
                        />
                        <button className="btn btn-secondary btn-sm" onClick={() => enregistrerTauxPerso(e.id)}>
                          Appliquer le taux
                        </button>
                        <input
                          type="text"
                          placeholder="Nouveau code"
                          style={{ width: 130 }}
                          value={codeReset[e.id] || ''}
                          onChange={(ev) => setCodeReset((c) => ({ ...c, [e.id]: ev.target.value }))}
                        />
                        <button className="btn btn-secondary btn-sm" onClick={() => reinitialiserCode(e.id)}>
                          Reinitialiser
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => toggleEmployeActif(e.id, !e.actif)}
                        >
                          {e.actif ? 'Desactiver' : 'Activer'}
                        </button>
                        {(!e.fiche_id || estPosteBook(e.fiche_poste) || e.nb_photos > 0) && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setBookOuvert(bookOuvert === e.id ? null : e.id)}
                          >
                            {bookOuvert === e.id ? 'Fermer le book' : `Book photos${e.nb_photos ? ` (${e.nb_photos})` : ''}`}
                          </button>
                        )}
                        <button className="btn btn-secondary btn-sm" onClick={() => ouvrirAffectations(e)}>
                          {affectation?.id === e.id ? 'Fermer' : 'Sites & postes'}
                        </button>
                        <button className="btn btn-secondary btn-sm" onClick={() => setDocsOuvert(docsOuvert === e.id ? null : e.id)}>
                          {docsOuvert === e.id ? 'Fermer' : 'Documents'}
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setFusionManuelle(fusionManuelle?.id === e.id ? null : { id: e.id, autreId: '', garderId: null, nomDe: null })}
                        >
                          {fusionManuelle?.id === e.id ? 'Fermer' : 'Fusionner avec...'}
                        </button>
                        <button className="btn btn-secondary btn-sm" onClick={() => ouvrirEditionNom(e)}>
                          {editionOuverte === e.id ? 'Fermer' : 'Corriger le nom'}
                        </button>
                        <button className="btn btn-secondary btn-sm" onClick={() => ouvrirDates(e)}>
                          {datesOuverte === e.id ? 'Fermer' : "Dates d'entree/sortie"}
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => supprimerEmploye(e.id, e.prenom ? `${e.prenom} ${e.nom}` : e.nom)}
                        >
                          Supprimer
                        </button>
                      </div>
                    </div>
                    {affectation?.id === e.id && (
                      <div className="entry" style={{ marginBottom: 10 }}>
                        <div style={{ fontWeight: 600, marginBottom: 4 }}>Sites et postes de {nomComplet(e)}</div>
                        <div className="small muted" style={{ marginBottom: 12 }}>
                          Au pointage, le salarie ne verra que les sites et postes coches. Rien de coche = acces a tous.
                        </div>
                        {[
                          ['sites', 'Sites', sites.filter((x) => x.actif !== false || affectation.sites.includes(x.id))],
                          ['postes', 'Postes', postes.filter((x) => x.actif !== false || affectation.postes.includes(x.id))]
                        ].map(([champ, titre, liste]) => (
                          <div className="field" key={champ}>
                            <label>
                              {titre} ({affectation[champ].length ? affectation[champ].length : 'tous'})
                            </label>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {liste.map((x) => {
                                const coche = affectation[champ].includes(x.id);
                                return (
                                  <button
                                    key={x.id}
                                    type="button"
                                    className={`btn btn-sm ${coche ? 'btn-primary' : 'btn-secondary'}`}
                                    onClick={() => basculerAffectation(champ, x.id)}
                                  >
                                    {coche ? '✓ ' : ''}
                                    {x.nom}
                                  </button>
                                );
                              })}
                              {affectation[champ].length > 0 && (
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAffectation((a) => ({ ...a, [champ]: [] }))}>
                                  Tout decocher (acces a tous)
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                        <button className="btn btn-primary btn-sm" disabled={affEnCours} onClick={() => enregistrerAffectations(e)}>
                          {affEnCours ? 'Enregistrement...' : 'Enregistrer les affectations'}
                        </button>

                        <div style={{ fontWeight: 600, margin: '18px 0 4px' }}>Remuneration par site</div>
                        <div className="small muted" style={{ marginBottom: 10 }}>
                          Taux horaire de ce salarie sur un site precis (prioritaire sur son taux perso et sur le taux du poste). Une
                          correction reajuste aussi le taux et le montant des vacations deja faites sur ce site depuis la date choisie.
                        </div>
                        <div className="field" style={{ maxWidth: 260 }}>
                          <label>Reajuster les vacations depuis le</label>
                          <input type="date" value={depuisReajust || `${mois}-01`} onChange={(ev) => setDepuisReajust(ev.target.value)} />
                        </div>
                        <div className="table-wrap" style={{ maxHeight: 300 }}>
                          <table style={{ minWidth: 0 }}>
                            <thead>
                              <tr>
                                <th>Site</th>
                                <th>Taux sur ce site (EUR/h)</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {sites
                                .filter(
                                  (st) =>
                                    (affectation.sites.length === 0 ? st.actif !== false : affectation.sites.includes(st.id)) ||
                                    (e.taux_sites || []).some((t) => t.site_id === st.id)
                                )
                                .map((st) => {
                                  const actuel = (e.taux_sites || []).find((t) => t.site_id === st.id);
                                  const cle = `${e.id}_${st.id}`;
                                  return (
                                    <tr key={st.id}>
                                      <td>{st.nom}</td>
                                      <td>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          style={{ width: 120 }}
                                          placeholder={e.taux_horaire != null ? `${e.taux_horaire} (perso)` : 'Taux du poste'}
                                          value={tauxSiteEdit[cle] ?? (actuel ? String(actuel.taux) : '')}
                                          onChange={(ev) => setTauxSiteEdit((c) => ({ ...c, [cle]: ev.target.value }))}
                                        />
                                      </td>
                                      <td style={{ textAlign: 'right' }}>
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          disabled={tauxSiteEdit[cle] === undefined || tauxSiteEdit[cle] === ''}
                                          onClick={() => enregistrerTauxSite(e, st.id, false)}
                                        >
                                          Appliquer
                                        </button>{' '}
                                        {actuel && (
                                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => enregistrerTauxSite(e, st.id, true)}>
                                            Retirer
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                    {fusionManuelle?.id === e.id && (
                      <div className="entry" style={{ marginBottom: 10 }}>
                        <div style={{ fontWeight: 600, marginBottom: 8 }}>Fusionner {nomComplet(e)} avec un autre compte</div>
                        <div className="field">
                          <label>Autre compte (meme personne)</label>
                          <select value={fusionManuelle.autreId} onChange={(ev) => choisirAutreCompte(ev.target.value)}>
                            <option value="">Choisir le compte en double...</option>
                            {employees
                              .filter((x) => x.id !== e.id)
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {nomComplet(x)} ({x.actif ? 'actif' : 'inactif'}, {x.nb_vacations || 0} vacation(s))
                                </option>
                              ))}
                          </select>
                        </div>
                        {fusionManuelle.autreId !== '' &&
                          (() => {
                            const paire = [e, employees.find((x) => x.id === fusionManuelle.autreId)].filter(Boolean);
                            const style = { display: 'flex', alignItems: 'center', gap: 10, textTransform: 'none', letterSpacing: 0, fontSize: 13.5, fontWeight: 500, color: 'var(--text)', cursor: 'pointer', marginBottom: 6 };
                            return (
                              <>
                                <div className="field">
                                  <label>Compte a garder (son code de connexion est conserve)</label>
                                  {paire.map((x) => (
                                    <label key={x.id} style={style}>
                                      <input
                                        type="radio"
                                        name={`garder-${e.id}`}
                                        checked={fusionManuelle.garderId === x.id}
                                        onChange={() => setFusionManuelle((f) => ({ ...f, garderId: x.id }))}
                                      />
                                      <span className={`pill ${x.actif ? 'pill-success' : 'pill-danger'}`}>{x.actif ? 'Actif' : 'Inactif'}</span>
                                      <span>
                                        {nomComplet(x)} &middot; {x.nb_vacations || 0} vacation(s)
                                        {x.derniere_vacation && <> &middot; derniere le {formatDateFr(x.derniere_vacation)}</>}
                                      </span>
                                    </label>
                                  ))}
                                </div>
                                <div className="field">
                                  <label>Nom a conserver</label>
                                  {paire.map((x) => (
                                    <label key={x.id} style={style}>
                                      <input
                                        type="radio"
                                        name={`nom-${e.id}`}
                                        checked={fusionManuelle.nomDe === x.id}
                                        onChange={() => setFusionManuelle((f) => ({ ...f, nomDe: x.id }))}
                                      />
                                      <span>{nomComplet(x)}</span>
                                    </label>
                                  ))}
                                </div>
                                <button className="btn btn-primary btn-sm" disabled={fusionEnCours} onClick={fusionnerManuellement}>
                                  {fusionEnCours ? 'Fusion...' : 'Fusionner les deux comptes'}
                                </button>
                              </>
                            );
                          })()}
                      </div>
                    )}
                    {docsOuvert === e.id && (
                      <div className="entry" style={{ marginBottom: 10 }}>
                        {e.fiche_id ? (
                          <DocumentsSalarie ficheId={e.fiche_id} />
                        ) : (
                          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className="small muted">
                              Ce salarie n&apos;a pas encore de fiche dans la base de donnees salaries : elle sera creee pour accueillir ses
                              documents.
                            </span>
                            <button className="btn btn-primary btn-sm" onClick={() => creerFicheDocuments(e)}>
                              Creer sa fiche
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {bookOuvert === e.id && (
                      <div className="entry" style={{ marginBottom: 10 }}>
                        {e.fiche_id ? (
                          <GaleriePhotos ficheId={e.fiche_id} onChange={chargerTout} />
                        ) : (
                          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                            <div className="field" style={{ margin: 0, minWidth: 220 }}>
                              <label>Poste du profil</label>
                              <select value={bookPoste} onChange={(ev) => setBookPoste(ev.target.value)}>
                                {POSTES_BOOK.map((b) => (
                                  <option key={b} value={b}>
                                    {b}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <button className="btn btn-primary btn-sm" onClick={() => creerFicheBook(e)}>
                              Creer sa fiche et ouvrir le book
                            </button>
                            <div className="small muted" style={{ flexBasis: '100%' }}>
                              Ce salarie n&apos;a pas encore de fiche dans la base de donnees salaries : elle sera creee avec ce
                              poste pour accueillir ses photos.
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {editionOuverte === e.id && (
                      <div className="entry" style={{ marginBottom: 10 }}>
                        <div className="row">
                          <div className="field">
                            <label>Nom</label>
                            <input
                              type="text"
                              value={nomEdit[e.id] ?? ''}
                              onChange={(ev) => setNomEdit((c) => ({ ...c, [e.id]: ev.target.value }))}
                            />
                          </div>
                          <div className="field">
                            <label>Prenom</label>
                            <input
                              type="text"
                              value={prenomEdit[e.id] ?? ''}
                              onChange={(ev) => setPrenomEdit((c) => ({ ...c, [e.id]: ev.target.value }))}
                            />
                          </div>
                        </div>
                        <button className="btn btn-primary btn-sm" onClick={() => enregistrerNomPrenom(e.id)}>
                          Enregistrer le nom
                        </button>
                      </div>
                    )}
                    {datesOuverte === e.id && (
                      <div className="entry" style={{ marginBottom: 10 }}>
                        <div className="row">
                          <div className="field">
                            <label>Date d&apos;entree</label>
                            <input
                              type="date"
                              value={dateEntreeEdit[e.id] ?? ''}
                              onChange={(ev) => setDateEntreeEdit((c) => ({ ...c, [e.id]: ev.target.value }))}
                            />
                          </div>
                          <div className="field">
                            <label>Date de sortie</label>
                            <input
                              type="date"
                              value={dateSortieEdit[e.id] ?? ''}
                              onChange={(ev) => setDateSortieEdit((c) => ({ ...c, [e.id]: ev.target.value }))}
                            />
                          </div>
                        </div>
                        <button className="btn btn-primary btn-sm" onClick={() => enregistrerDates(e.id)}>
                          Enregistrer les dates
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {onglet === 'rapport' && (
          <div className="card">
            <div className="card-title">Rapport par salarie &mdash; heures par mois et par site</div>
            <div className="field" style={{ maxWidth: 320 }}>
              <label>Salarie</label>
              <select value={rapportEmploye} onChange={(e) => setRapportEmploye(e.target.value)}>
                <option value="">Choisir un salarie</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.prenom ? `${e.prenom} ${e.nom}` : e.nom}
                  </option>
                ))}
              </select>
            </div>

            {!rapportEmploye && <div className="empty-state">Selectionnez un salarie pour voir son historique.</div>}

            {rapportEmploye && rapportChargement && (
              <div className="center-loading">
                <div className="spinner" />
              </div>
            )}

            {rapportEmploye && !rapportChargement && rapportData && rapportData.rows.length === 0 && (
              <div className="empty-state">Aucune vacation enregistree pour ce salarie.</div>
            )}

            {rapportEmploye && !rapportChargement && rapportData && rapportData.rows.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mois</th>
                      {rapportData.sites.map((s) => (
                        <th key={s.id}>{s.nom}</th>
                      ))}
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rapportData.rows.map((row) => (
                      <tr key={row.mois}>
                        <td style={{ fontWeight: 600 }}>{libelleMois(row.mois)}</td>
                        {rapportData.sites.map((s) => {
                          const cellule = row.parSite[s.id];
                          return (
                            <td key={s.id}>
                              {cellule ? (
                                <>
                                  {cellule.heures.toFixed(2)} h
                                  <div className="small muted">{formatEuros(cellule.montant)}</div>
                                </>
                              ) : (
                                <span className="muted">&ndash;</span>
                              )}
                            </td>
                          );
                        })}
                        <td style={{ fontWeight: 600 }}>
                          {row.totalHeures.toFixed(2)} h
                          <div className="small muted">{formatEuros(row.totalMontant)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th>Total</th>
                      {rapportData.sites.map((s) => (
                        <th key={s.id}>
                          {(rapportData.totalsBySite[s.id]?.heures || 0).toFixed(2)} h
                          <div className="small" style={{ textTransform: 'none', fontWeight: 400 }}>
                            {formatEuros(rapportData.totalsBySite[s.id]?.montant)}
                          </div>
                        </th>
                      ))}
                      <th>
                        {rapportData.grandTotal.heures.toFixed(2)} h
                        <div className="small" style={{ textTransform: 'none', fontWeight: 400 }}>
                          {formatEuros(rapportData.grandTotal.montant)}
                        </div>
                      </th>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}

        {onglet === 'anomalies' && (
          <div className="card">
            <div className="card-title">Alertes remontees par les clients ({libelleMois(mois)})</div>
            <div className="small muted" style={{ marginBottom: 14 }}>
              Erreurs ou objections signalees par les comptes clients sur les vacations declarees dans leurs sites. Votre reponse est
              visible par le client.
            </div>
            {signalements.length === 0 && <div className="empty-state">Aucune alerte client ce mois-ci.</div>}
            {signalements.length > 0 && (
              <div className="list">
                {signalements.map((sg) => (
                  <div className="list-row" key={sg.id} style={{ alignItems: 'flex-start' }}>
                    <div className="list-row-main">
                      <div className="list-row-title">
                        <span data-no-translate="">{sg.prenom ? `${sg.prenom} ${sg.nom}` : sg.nom}</span>
                        <span className={`pill ${sg.statut === 'ouvert' ? 'pill-danger' : 'pill-success'}`} style={{ marginLeft: 8 }}>
                          {sg.statut === 'ouvert' ? 'Alerte Client remontee' : 'Traitee'}
                        </span>
                        <span className="pill pill-warning" style={{ marginLeft: 6 }}>{sg.motif}</span>
                      </div>
                      <div className="list-row-sub">
                        Vacation du {sg.shift_date.split('-').reverse().join('/')} &middot; <span data-no-translate="">{sg.site}</span> &middot;{' '}
                        <span data-no-translate="">{sg.poste}</span> &middot; {sg.heure_debut}&ndash;{sg.heure_fin}
                      </div>
                      <div className="list-row-sub">
                        Signale par <span data-no-translate="">{sg.compte || '?'}</span> le {sg.le}
                      </div>
                      {sg.message && (
                        <div style={{ marginTop: 6, padding: '8px 10px', background: 'var(--surface-2)', borderRadius: 8, whiteSpace: 'pre-wrap' }} data-no-translate="">
                          {sg.message}
                        </div>
                      )}
                      {sg.statut === 'traite' && sg.reponse && (
                        <div className="small" style={{ marginTop: 6 }}>
                          Reponse : <span data-no-translate="">{sg.reponse}</span>
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220 }}>
                      {sg.statut === 'ouvert' ? (
                        <>
                          <textarea
                            rows={2}
                            placeholder="Reponse au client (optionnel)"
                            value={reponsesSig[sg.id] || ''}
                            onChange={(e) => setReponsesSig((r) => ({ ...r, [sg.id]: e.target.value }))}
                          />
                          <button className="btn btn-primary btn-sm" onClick={() => traiterSignalement(sg.id, 'traite')}>
                            Marquer comme traitee
                          </button>
                        </>
                      ) : (
                        <button className="btn btn-secondary btn-sm" onClick={() => traiterSignalement(sg.id, 'ouvert')}>
                          Rouvrir
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {onglet === 'anomalies' && (
          <div className="card">
            <div className="card-title">Anomalies &mdash; infractions au droit du travail ({libelleMois(mois)})</div>
            <div className="small muted" style={{ marginBottom: 14 }}>
              Detection automatique sur les vacations enregistrees ce mois-ci : poste de 12h ou plus d&apos;affilee,
              repos de moins de 24h apres un tel poste, et depassement des seuils mensuels de 151h et 170h.
            </div>

            {anomalies.length === 0 && <div className="empty-state">Aucune anomalie detectee ce mois-ci.</div>}

            {anomalies.length > 0 && (
              <div className="list">
                {anomalies.map((a, idx) => (
                  <div className="list-row" key={idx}>
                    <div className="list-row-main">
                      <div className="list-row-title">
                        {a.nom}
                        <span
                          className={`pill ${a.gravite === 'critique' ? 'pill-danger' : 'pill-warning'}`}
                          style={{ marginLeft: 8 }}
                        >
                          {ANOMALIE_LABELS[a.type] || a.type}
                        </span>
                      </div>
                      <div className="list-row-sub">{a.message}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {onglet === 'sites' && (
          <div className="card">
            <div className="card-title">Ajouter un site</div>
            {siteMessage && (
              <div className={`alert ${siteMessage.type === 'error' ? 'alert-error' : 'alert-success'}`}>{siteMessage.texte}</div>
            )}
            <form onSubmit={ajouterSite} className="row">
              <div className="field">
                <label>Nom du site</label>
                <input type="text" value={nouvSite} onChange={(e) => setNouvSite(e.target.value)} required />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button className="btn btn-primary" type="submit">
                  Ajouter
                </button>
              </div>
            </form>

            <div style={{ marginTop: 22 }} className="list">
              {sites.map((s) =>
                siteEdition?.id === s.id ? (
                  <form className="list-row" key={s.id} onSubmit={enregistrerSite} style={{ flexWrap: 'wrap' }}>
                    <div className="field" style={{ margin: 0, flex: 1, minWidth: 200 }}>
                      <label>Nom du site</label>
                      <input
                        type="text"
                        value={siteEdition.nom}
                        onChange={(e) => setSiteEdition((x) => ({ ...x, nom: e.target.value }))}
                        autoFocus
                        required
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignSelf: 'flex-end' }}>
                      <button className="btn btn-primary btn-sm" type="submit">
                        Enregistrer
                      </button>
                      <button className="btn btn-secondary btn-sm" type="button" onClick={() => setSiteEdition(null)}>
                        Annuler
                      </button>
                    </div>
                  </form>
                ) : (
                <div className="list-row" key={s.id}>
                  <div className="list-row-main">
                    <div className="list-row-title">{s.nom}</div>
                    <div className="list-row-sub">{s.actif ? 'Actif' : 'Inactif'}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSiteMessage(null);
                        setSiteEdition({ id: s.id, nom: s.nom });
                      }}
                    >
                      Modifier
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => toggleSiteActif(s.id, !s.actif)}>
                      {s.actif ? 'Desactiver' : 'Activer'}
                    </button>
                    <button className="btn btn-danger btn-sm" onClick={() => supprimerSite(s.id)}>
                      Supprimer
                    </button>
                  </div>
                </div>
                )
              )}
            </div>
          </div>
        )}

        {onglet === 'postes' && (
          <div className="card">
            <div className="card-title">Ajouter un poste</div>
            {posteMessage && (
              <div className={`alert ${posteMessage.type === 'error' ? 'alert-error' : 'alert-success'}`}>{posteMessage.texte}</div>
            )}
            <form onSubmit={ajouterPoste} className="row">
              <div className="field">
                <label>Nom du poste</label>
                <input type="text" value={nouvPoste} onChange={(e) => setNouvPoste(e.target.value)} required />
              </div>
              <div className="field">
                <label>Taux horaire (EUR)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={nouvTaux}
                  onChange={(e) => setNouvTaux(e.target.value)}
                  required
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button className="btn btn-primary" type="submit">
                  Ajouter
                </button>
              </div>
            </form>

            <div style={{ marginTop: 22 }} className="list">
              {postes.map((p) =>
                posteEdition?.id === p.id ? (
                  <form className="list-row" key={p.id} onSubmit={enregistrerPoste} style={{ flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 10, flex: 1, minWidth: 260, flexWrap: 'wrap' }}>
                      <div className="field" style={{ margin: 0, flex: 2, minWidth: 160 }}>
                        <label>Nom du poste</label>
                        <input
                          type="text"
                          value={posteEdition.nom}
                          onChange={(e) => setPosteEdition((x) => ({ ...x, nom: e.target.value }))}
                          autoFocus
                          required
                        />
                      </div>
                      <div className="field" style={{ margin: 0, flex: 1, minWidth: 120 }}>
                        <label>Taux horaire (EUR)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={posteEdition.taux_horaire}
                          onChange={(e) => setPosteEdition((x) => ({ ...x, taux_horaire: e.target.value }))}
                          required
                        />
                      </div>
                      <div className="field" style={{ margin: 0, flex: 1, minWidth: 160 }}>
                        <label>Reajuster les vacations depuis le</label>
                        <input
                          type="date"
                          value={posteEdition.depuis || ''}
                          onChange={(e) => setPosteEdition((x) => ({ ...x, depuis: e.target.value }))}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignSelf: 'flex-end' }}>
                      <button className="btn btn-primary btn-sm" type="submit">
                        Enregistrer
                      </button>
                      <button className="btn btn-secondary btn-sm" type="button" onClick={() => setPosteEdition(null)}>
                        Annuler
                      </button>
                    </div>
                  </form>
                ) : (
                <div className="list-row" key={p.id}>
                  <div className="list-row-main">
                    <div className="list-row-title">{p.nom}</div>
                    <div className="list-row-sub">
                      {formatEuros(p.taux_horaire)}/h &middot; {p.actif ? 'Actif' : 'Inactif'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setPosteMessage(null);
                        setPosteEdition({ id: p.id, nom: p.nom, taux_horaire: String(p.taux_horaire ?? ''), depuis: `${mois}-01` });
                      }}
                    >
                      Modifier
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => togglePosteActif(p.id, !p.actif)}
                    >
                      {p.actif ? 'Desactiver' : 'Activer'}
                    </button>
                    <button className="btn btn-danger btn-sm" onClick={() => supprimerPoste(p.id)}>
                      Supprimer
                    </button>
                  </div>
                </div>
                )
              )}
            </div>
          </div>
        )}

        {onglet === 'planning' && (
          <>
            <div className="card">
              <div className="card-title">Envoyer un planning</div>
              <div className="small muted" style={{ marginBottom: 14 }}>
                Ajoutez les creneaux prevus (un par jour, ou plusieurs pour couvrir une semaine ou un mois entier),
                choisissez les salaries destinataires, puis envoyez : chaque salarie retrouve ces creneaux, en
                lecture seule, dans son propre espace.
              </div>

              {planMessage && (
                <div className={`alert ${planMessage.type === 'error' ? 'alert-error' : 'alert-success'}`}>
                  {planMessage.texte}
                </div>
              )}

              <form onSubmit={envoyerPlanning}>
                <label>Destinataires</label>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 16,
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    padding: 12
                  }}
                >
                  <button type="button" className="btn btn-secondary btn-sm" onClick={togglePlanTousEmployes}>
                    Tout / Aucun
                  </button>
                  {employees
                    .filter((e) => e.actif)
                    .map((e) => (
                      <label
                        key={e.id}
                        className="pill"
                        style={{
                          cursor: 'pointer',
                          background: planEmployeIds.includes(e.id) ? 'var(--success-bg)' : 'var(--surface-2)',
                          color: planEmployeIds.includes(e.id) ? 'var(--success)' : 'var(--text-muted)',
                          textTransform: 'none',
                          fontWeight: 500
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={planEmployeIds.includes(e.id)}
                          onChange={() => togglePlanEmploye(e.id)}
                          style={{ marginRight: 5 }}
                        />
                        {e.prenom ? `${e.prenom} ${e.nom}` : e.nom}
                      </label>
                    ))}
                </div>

                {planEntrees.map((pe, index) => (
                  <div className="entry" key={index}>
                    <div className="entry-head">
                      <span className="entry-num">Creneau {index + 1}</span>
                      {planEntrees.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => retirerPlanEntree(index)}
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                    <div className="row">
                      <div className="field">
                        <label>Type</label>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {[
                            ['travail', 'Travail'],
                            ['repos', 'Repos']
                          ].map(([v, l]) => (
                            <button
                              key={v}
                              type="button"
                              className={`btn btn-sm ${pe.type === v ? 'btn-primary' : 'btn-secondary'}`}
                              onClick={() => majPlanEntree(index, 'type', v)}
                            >
                              {l}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="field">
                        <label>Repetition</label>
                        <select value={pe.recurrence} onChange={(ev) => majPlanEntree(index, 'recurrence', ev.target.value)}>
                          <option value="unique">Une seule date</option>
                          <option value="hebdo">Chaque semaine (jours choisis)</option>
                        </select>
                      </div>
                      {pe.recurrence === 'unique' && (
                        <div className="field">
                          <label>Date</label>
                          <input
                            type="date"
                            value={pe.date}
                            onChange={(ev) => majPlanEntree(index, 'date', ev.target.value)}
                            required
                          />
                        </div>
                      )}
                    </div>
                    {pe.recurrence === 'hebdo' && (
                      <>
                        <div className="field">
                          <label>Jours de la semaine</label>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {JOURS_SEMAINE.map((j) => {
                              const coche = pe.jours.includes(j.n);
                              return (
                                <button
                                  key={j.n}
                                  type="button"
                                  className={`btn btn-sm ${coche ? 'btn-primary' : 'btn-secondary'}`}
                                  style={{ minWidth: 52 }}
                                  onClick={() =>
                                    majPlanEntree(
                                      index,
                                      'jours',
                                      coche ? pe.jours.filter((x) => x !== j.n) : [...pe.jours, j.n].sort()
                                    )
                                  }
                                >
                                  {j.court}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div className="row">
                          <div className="field">
                            <label>Du</label>
                            <input type="date" value={pe.du} onChange={(ev) => majPlanEntree(index, 'du', ev.target.value)} required />
                          </div>
                          <div className="field">
                            <label>Au</label>
                            <input type="date" value={pe.au} onChange={(ev) => majPlanEntree(index, 'au', ev.target.value)} required />
                          </div>
                          <div className="field" style={{ display: 'flex', alignItems: 'flex-end' }}>
                            <div className="small muted" style={{ paddingBottom: 12 }}>
                              {datesDuCreneau(pe).length} date(s) generee(s)
                              {datesDuCreneau(pe).length > 0 && (
                                <>
                                  {' '}
                                  : du {dateCourte(datesDuCreneau(pe)[0])} au {dateCourte(datesDuCreneau(pe).slice(-1)[0])}
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                    {pe.type === 'travail' && (
                      <div className="row">
                        <div className="field">
                          <label>Site</label>
                          <select
                            value={pe.site_id}
                            onChange={(ev) => majPlanEntree(index, 'site_id', ev.target.value)}
                            required
                          >
                            <option value="">Choisir un site</option>
                            {sites.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.nom}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label>Poste (optionnel)</label>
                          <select
                            value={pe.poste_id}
                            onChange={(ev) => majPlanEntree(index, 'poste_id', ev.target.value)}
                          >
                            <option value="">-</option>
                            {postes.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nom}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                    <div className="row">
                      {pe.type === 'travail' && (
                        <>
                          <div className="field">
                            <label>Debut</label>
                            <input
                              type="time"
                              value={pe.heure_debut}
                              onChange={(ev) => majPlanEntree(index, 'heure_debut', ev.target.value)}
                              required
                            />
                          </div>
                          <div className="field">
                            <label>Fin</label>
                            <input
                              type="time"
                              value={pe.heure_fin}
                              onChange={(ev) => majPlanEntree(index, 'heure_fin', ev.target.value)}
                              required
                            />
                          </div>
                          <div className="field">
                            <label>Pause</label>
                            <select value={pe.pause_minutes} onChange={(ev) => majPlanEntree(index, 'pause_minutes', Number(ev.target.value))}>
                              {OPTIONS_PAUSE.map((m) => (
                                <option key={m} value={m}>
                                  {m === 0 ? 'Aucune' : libellePause(m)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      )}
                      <div className="field">
                        <label>Note (optionnel)</label>
                        <input
                          type="text"
                          placeholder={pe.type === 'repos' ? 'Ex. conge, repos hebdomadaire' : 'Ex. apporter badge'}
                          value={pe.note}
                          onChange={(ev) => majPlanEntree(index, 'note', ev.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                ))}

                <div className="flex-between" style={{ marginTop: 14, marginBottom: 16 }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={ajouterPlanEntree}>
                    + Ajouter un creneau
                  </button>
                  <span className="small muted">
                    {planEntrees.reduce((n, pe) => n + datesDuCreneau(pe).length, 0)} creneau(x) &times; {planEmployeIds.length} salarie(s)
                  </span>
                </div>

                <button className="btn btn-primary btn-block" type="submit" disabled={planEnvoiEnCours}>
                  {planEnvoiEnCours ? 'Envoi...' : 'Envoyer le planning'}
                </button>
              </form>
            </div>

            <div className="card">
              <div className="card-title">Planning envoye &mdash; {libelleMois(mois)}</div>
              {planningParEmploye().length === 0 ? (
                <div className="empty-state">Aucun planning envoye pour ce mois.</div>
              ) : (
                <div className="scroll-zone">
                {planningParEmploye().map((groupe) => (
                  <div key={groupe.employeeId} style={{ marginBottom: 18 }}>
                    <div className="flex-between" style={{ marginBottom: 8 }}>
                      <div style={{ fontWeight: 600 }}>
                        {groupe.prenom ? `${groupe.prenom} ${groupe.nom}` : groupe.nom}
                      </div>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() =>
                          effacerPlanningEmploye(
                            groupe.employeeId,
                            groupe.prenom ? `${groupe.prenom} ${groupe.nom}` : groupe.nom
                          )
                        }
                      >
                        Effacer tout
                      </button>
                    </div>
                    <div className="list">
                      {groupe.entrees.map((p) => (
                        <div className="list-row" key={p.id}>
                          <div className="list-row-main">
                            <div className="list-row-title">
                              {new Date(p.planning_date).toLocaleDateString('fr-FR', {
                                weekday: 'short',
                                day: '2-digit',
                                month: 'short'
                              })}{' '}
                              &middot; {p.type === 'repos' ? <span className="pill pill-info">Repos</span> : p.site}
                            </div>
                            <div className="list-row-sub">
                              {p.type === 'repos' ? (
                                p.note || 'Jour de repos'
                              ) : (
                                <>
                                  {p.poste && `${p.poste} · `}
                                  {p.heure_debut}&ndash;{p.heure_fin}
                                  {p.pause_minutes > 0 && (
                                    <>
                                      {' '}&middot; <span>pause</span> {libellePause(p.pause_minutes)}
                                    </>
                                  )}
                                  {p.note && ` · ${p.note}`}
                                  {p.shift_id && (
                                    <>
                                      {' '}
                                      <span className="pill pill-success">Pointe</span>
                                      {(p.shift_heure_debut !== p.heure_debut || p.shift_heure_fin !== p.heure_fin) && (
                                        <> reel : {p.shift_heure_debut}&ndash;{p.shift_heure_fin}</>
                                      )}
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => supprimerPlanEntree(p.id)}
                            title="Supprimer ce creneau"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                </div>
              )}
            </div>
          </>
        )}

        {onglet === 'base' && <BaseSalaries postes={postes} onSalarieCree={chargerTout} />}

        {onglet === 'clients' && <BaseClients postes={postes} onSitesModifies={chargerTout} />}

        {onglet === 'facturation' && <Facturation mois={mois} libelleMois={libelleMois} />}

        {onglet === 'comptes-clients' && <ComptesClients />}
      </div>
    </div>
  );
}
