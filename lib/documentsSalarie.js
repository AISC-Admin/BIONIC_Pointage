// Types de documents administratifs d'un salarie (sans dependance serveur).
export const TYPE_FICHE_COMMERCIALE = 'Fiche Presentation Commerciale';

export const TYPES_DOCUMENTS_SALARIE = [
  'Fiche de paie',
  'Contrat de travail',
  'Avenant au contrat',
  'Certificat de travail',
  'Attestation Pole emploi',
  'Solde de tout compte',
  TYPE_FICHE_COMMERCIALE,
  'Autre'
];

// Visible par le salarie dans son espace : tout sauf la fiche commerciale.
export function visibleParSalarie(type) {
  return type !== TYPE_FICHE_COMMERCIALE;
}
