import { contactPhone, driverInstructions } from './driver-view';

const partner = { phone: 'partner:p1', partnerAccount: { phone: '+22370569814' } };
const client = { phone: '+22370000000', partnerAccount: null };
const details = { parcelDescription: '2 burgers', isFragile: false, notes: null, payer: 'sender' };

describe('driver view', () => {
  it("donne le numero de l'entreprise, jamais le numero interne du compte", () => {
    expect(contactPhone(partner)).toBe('+22370569814');
    expect(contactPhone(client)).toBe('+22370000000');
  });

  it('ajoute qui paie, le caractere fragile et le message pour une livraison de partenaire', () => {
    const text = driverInstructions(partner, { ...details, isFragile: true, notes: 'portail bleu', payer: 'recipient' }, 1500);
    expect(text).toBe('2 burgers — FRAGILE — PAIEMENT : le destinataire vous paie 1500 FCFA — Message : portail bleu');
    expect(driverInstructions(partner, details, 500)).toContain("l'expediteur vous paie 500 FCFA");
  });

  it('laisse inchangees les livraisons des clients ordinaires', () => {
    expect(driverInstructions(client, { ...details, notes: 'x', payer: 'recipient' }, 1500)).toBe('2 burgers');
    expect(driverInstructions(client, null, 1500)).toBeUndefined();
  });
});
