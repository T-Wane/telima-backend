import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminPartnersService } from './admin-partners.service';

// Quartier de test : carre autour de (12.61, -7.97).
const faladie = {
  id: 'z1', name: 'Faladie Est', city: 'Bamako', isActive: true,
  centerLat: 12.61, centerLng: -7.97, radiusKm: 1.6,
  polygon: [[12.60, -7.98], [12.60, -7.96], [12.62, -7.96], [12.62, -7.98]],
};

function build() {
  const prisma = {
    partner: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    partnerTariff: { findUnique: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    serviceZone: { findMany: jest.fn().mockResolvedValue([faladie]), count: jest.fn() },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  return { prisma, service: new AdminPartnersService(prisma as never) };
}

const partner = { id: 'p1', name: 'Brooklin', lat: 12.61, lng: -7.97, _count: { tariffs: 2 } };

describe('AdminPartnersService', () => {
  it("trouve le quartier de depart d'un partenaire d'apres sa position", async () => {
    const { prisma, service } = build();
    prisma.partner.findMany.mockResolvedValue([partner, { ...partner, id: 'p2', lat: 12.7, lng: -7.97 }]);
    const list = await service.list();
    expect(list[0].originZone).toEqual({ id: 'z1', name: 'Faladie Est' });
    expect(list[0].tariffCount).toBe(2);
    expect(list[1].originZone).toBeNull();
  });

  it('renvoie le detail avec les prix en nombres', async () => {
    const { prisma, service } = build();
    prisma.partner.findUnique.mockResolvedValue({ ...partner, tariffs: [{ zoneId: 'z2', price: '1500.00' }] });
    const detail = await service.get('p1');
    expect(detail.tariffs).toEqual([{ zoneId: 'z2', price: 1500 }]);
    expect(detail.originZone?.name).toBe('Faladie Est');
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

  describe('prix par quartier', () => {
    it('remplace tous les prix en une seule transaction', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      prisma.serviceZone.count.mockResolvedValue(2);
      const result = await service.setTariffs('p1', [{ zoneId: 'a', price: 1500 }, { zoneId: 'b', price: 2000 }]);
      expect(result).toEqual({ count: 2 });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.partnerTariff.createMany.mock.calls[0][0].data).toEqual([
        { partnerId: 'p1', zoneId: 'a', price: 1500 },
        { partnerId: 'p1', zoneId: 'b', price: 2000 },
      ]);
    });

    it('refuse deux prix pour le meme quartier', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      await expect(service.setTariffs('p1', [{ zoneId: 'a', price: 1 }, { zoneId: 'a', price: 2 }])).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuse un quartier supprime', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      prisma.serviceZone.count.mockResolvedValue(1);
      await expect(service.setTariffs('p1', [{ zoneId: 'a', price: 1 }, { zoneId: 'gone', price: 2 }])).rejects.toBeInstanceOf(BadRequestException);
    });

    it('vide tous les prix quand la liste est vide', async () => {
      const { prisma, service } = build();
      prisma.partner.findUnique.mockResolvedValue({ id: 'p1' });
      await expect(service.setTariffs('p1', [])).resolves.toEqual({ count: 0 });
      expect(prisma.serviceZone.count).not.toHaveBeenCalled();
    });

    it('donne le prix vers un quartier, ou null s il n est pas desservi', async () => {
      const { prisma, service } = build();
      prisma.partnerTariff.findUnique.mockResolvedValueOnce({ price: '1800.00' }).mockResolvedValueOnce(null);
      await expect(service.priceFor('p1', 'a')).resolves.toBe(1800);
      await expect(service.priceFor('p1', 'b')).resolves.toBeNull();
    });
  });
});
