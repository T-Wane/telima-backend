// Ce que le chauffeur doit voir pour une livraison demandee par un partenaire Flash Business.
// L'application chauffeur publiee affiche `client.phone` et `parcelDescription` : on les complete
// cote serveur pour ne pas dependre d'une nouvelle version de l'application.

type ClientContact = { phone: string; partnerAccount?: { phone: string } | null };

type Details = {
  parcelDescription?: string | null;
  isFragile?: boolean;
  notes?: string | null;
  payer?: string;
};

// Le compte d'un partenaire a un numero interne inutilisable : on donne celui de l'entreprise.
export const contactPhone = (client: ClientContact): string =>
  client.partnerAccount?.phone ?? client.phone;

// Consignes lues par le chauffeur. Les livraisons des clients ordinaires restent inchangees.
export function driverInstructions(
  client: ClientContact,
  details: Details | null | undefined,
  price: number,
): string | undefined {
  if (!details) return undefined;
  if (!client.partnerAccount) return details.parcelDescription ?? undefined;
  const amount = `${Math.round(price)} FCFA`;
  return [
    details.parcelDescription,
    details.isFragile ? 'FRAGILE' : null,
    details.payer === 'recipient'
      ? `PAIEMENT : le destinataire vous paie ${amount}`
      : `PAIEMENT : l'expediteur vous paie ${amount}`,
    details.notes ? `Message : ${details.notes}` : null,
  ]
    .filter(Boolean)
    .join(' — ');
}
