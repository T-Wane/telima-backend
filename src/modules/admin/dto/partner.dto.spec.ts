import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePartnerDto, SetPartnerTariffsDto, UpdatePartnerDto } from './partner.dto';

const base = {
  name: 'Brooklin fast food', managerName: 'Awa Keita', phone: '+22370000001',
  address: 'ACI 2000', lat: 12.63, lng: -8.0,
};
const errors = async (cls: new () => object, plain: object) =>
  (await validate(plainToInstance(cls, plain))).map((e) => e.property);

describe('partner DTO', () => {
  it('accepte un formulaire dont les champs facultatifs sont vides', async () => {
    expect(await errors(CreatePartnerDto, { ...base, email: '', activityType: '  ', notes: '' })).toEqual([]);
    expect(await errors(CreatePartnerDto, { ...base, email: null, activityType: null, notes: null })).toEqual([]);
    expect(await errors(UpdatePartnerDto, { email: '' })).toEqual([]);
  });

  it('refuse un email mal ecrit, un telephone invalide et une position hors du globe', async () => {
    expect(await errors(CreatePartnerDto, { ...base, email: 'pas-un-email' })).toContain('email');
    expect(await errors(CreatePartnerDto, { ...base, phone: '12' })).toContain('phone');
    expect(await errors(CreatePartnerDto, { ...base, lat: 95 })).toContain('lat');
    expect(await errors(CreatePartnerDto, { ...base, status: 'inconnu' })).toContain('status');
  });

  it('valide les prix : case H3 de 15 caracteres, nom, prix positif, pas de centimes inattendus', async () => {
    const t = { cell: '885440d71dfffff', label: 'Faladie', price: 1500 };
    expect(await errors(SetPartnerTariffsDto, { tariffs: [t] })).toEqual([]);
    expect(await errors(SetPartnerTariffsDto, { tariffs: [{ ...t, cell: 'abc' }] })).toContain('tariffs');
    expect(await errors(SetPartnerTariffsDto, { tariffs: [{ ...t, label: '' }] })).toContain('tariffs');
    expect(await errors(SetPartnerTariffsDto, { tariffs: [{ ...t, price: -5 }] })).toContain('tariffs');
    expect(await errors(SetPartnerTariffsDto, { tariffs: [{ ...t, price: 1500.123 }] })).toContain('tariffs');
    expect(await errors(SetPartnerTariffsDto, { tariffs: 'texte' })).toContain('tariffs');
  });
});
