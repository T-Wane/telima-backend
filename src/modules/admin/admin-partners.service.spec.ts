import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AdminPartnersService } from './admin-partners.service';

// Cases H3 (resolution 8) de test.
const CELL_A = '885440d71dfffff';
const CELL_B = '885440d2bbfffff';

function build() {
  const prisma = {
    partner: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    partnerCellTariff: { deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  return { prisma, service: new AdminPartnersService(prisma as never) };
}

const partner = { id: 'p1', name: 'Brooklin', lat: 12.61, lng: -7.97, _count: { cellTariffs: 2 } };

describe('AdminPartnersService', () => {
  it('compte les zones desservies de chaque partenaire', async () => {
    const { prisma, service } = build();
    prisma.partner.findMany.mockResolvedValue([partner, { ...partner, id: 'p2', _count: { cellTariffs: 0 } }]);
    const list = await service.list();
    expect(list.map((p) => p.tariffCount)).toEqual([2, 0]);
  });

  it('renvoie le detail avec les prix par case en nombres, et les anciens prix par zone a part', async () => {
    const { prisma, service } = build();
    prisma.partner.findUnique.mockResolvedValue({
      ...partner,
      cellTariffs: [{ cell: CELL_A, label: 'Faladie', price: '1500.00' }],
      tariffs: [{ zoneId: 'z2', price: '900.00', zone: { name: 'Badala' } }],
    });
    const detail = await service.get('p1');
    expect(detail.tariffs).toEqual([{ cell: CELL_A, label: 'Faladie', price: 1500 }]);
    expect(detail.legacyTariffs).toEqual([{ zoneId: 'z2', name: 'Badala', price: 900 }]);
  });

  it('refuse un partenaire inconnu', async () => {
    const { prisma, service } = build();
    prisma.partner.findUnique.mockResolvedValue(null);
    await expect(service.get('x')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('x', { name: 'A' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('transforme un email vide en absence d email', async () => {
    const { prisma, service } = build();
    prisma.partner.create.mockResolvedValue({ id: 'p9' });
    await service.create({ name: 'Chez Awa', managerName: 'Awa', phone: '+22370000000', email: '  ', address: 'ACI 2000', lat: 12.6, lng: -8 });
    expect(prisma.partner.create.mock.calls[0][0].data.email).toBeNull();
  });

  describe('prix par case', () => {
    it('remplace tous les prix en une seule transaction', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      const result = await service.setTariffs('p1', [
        { cell: CELL_A, label: ' Faladie ', price: 1500 },
        { cell: CELL_B, label: 'ACI 2000', price: 2000 },
      ]);
      expect(result).toEqual({ count: 2 });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.partnerCellTariff.createMany.mock.calls[0][0].data).toEqual([
        { partnerId: 'p1', cell: CELL_A, label: 'Faladie', price: 1500 },
        { partnerId: 'p1', cell: CELL_B, label: 'ACI 2000', price: 2000 },
      ]);
    });

    it('refuse deux prix pour la meme case', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      const item = { cell: CELL_A, label: 'Faladie', price: 1 };
      await expect(service.setTariffs('p1', [item, { ...item, price: 2 }])).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuse une case qui n est pas une case H3 de resolution 8', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      const item = { label: 'X', price: 1 };
      await expect(service.setTariffs('p1', [{ ...item, cell: 'pas-une-case' }])).rejects.toBeInstanceOf(BadRequestException);
      // Une case valide mais de resolution 7 (plus grande) est refusee aussi.
      await expect(service.setTariffs('p1', [{ ...item, cell: '875440d71ffffff' }])).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('vide tous les prix quand la liste est vide', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      await expect(service.setTariffs('p1', [])).resolves.toEqual({ count: 0 });
      expect(prisma.partnerCellTariff.deleteMany).toHaveBeenCalledWith({ where: { partnerId: 'p1' } });
    });
  });
});

describe('AdminPartnersService — acces Flash Business', () => {
  function withUsers(partnerRow: object | null) {
    const prisma = {
      partner: { findUnique: jest.fn().mockResolvedValue(partnerRow), update: jest.fn() },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'u1' }),
        update: jest.fn(),
      },
    };
    return { prisma, service: new AdminPartnersService(prisma as never) };
  }
  const row = { id: 'p1', name: 'Brooklin', managerName: 'Awa', userId: null };

  it('cree le compte, genere un mot de passe lisible et le relie au partenaire', async () => {
    const { prisma, service } = withUsers(row);
    const res = await service.setAccess('p1', { email: ' awa@brooklin.ml ' });
    expect(res.email).toBe('awa@brooklin.ml');
    expect(res.generated).toBe(true);
    expect(res.password).toMatch(/^[a-zA-Z2-9]{10}$/);
    expect(res.password).not.toMatch(/[0OIl1]/);
    const data = prisma.user.create.mock.calls[0][0].data;
    expect(data.role).toBe('business');
    expect(data.passwordHash).not.toBe(res.password);
    expect(data.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(prisma.partner.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { userId: 'u1' } });
  });

  it('renouvelle le mot de passe d un compte existant et le reactive', async () => {
    const { prisma, service } = withUsers({ ...row, userId: 'u9' });
    const res = await service.setAccess('p1', { email: 'awa@brooklin.ml', password: 'MotDePasse42' });
    expect(res).toMatchObject({ password: 'MotDePasse42', generated: false });
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.user.update.mock.calls[0][0]).toMatchObject({ where: { id: 'u9' }, data: { isActive: true } });
  });

  it('refuse un email deja utilise par un autre compte', async () => {
    const { prisma, service } = withUsers(row);
    prisma.user.findFirst.mockResolvedValue({ id: 'autre' });
    await expect(service.setAccess('p1', { email: 'x@y.ml' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('a la suppression du partenaire, coupe le compte et libere son email', async () => {
    const { prisma, service } = withUsers({ ...row, userId: 'u9' });
    (prisma as unknown as { partner: { delete: jest.Mock } }).partner.delete = jest.fn();
    await service.remove('p1');
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u9' }, data: { isActive: false, email: null } });
  });

  it('coupe l acces sans supprimer le compte', async () => {
    const { prisma, service } = withUsers({ ...row, userId: 'u9' });
    await service.revokeAccess('p1');
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u9' }, data: { isActive: false } });
  });
});
