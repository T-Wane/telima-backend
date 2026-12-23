import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BusinessService, estimateRoute, parsePeriod, straightLineMeters } from './business.service';
import { CreateBusinessDeliveryDto } from './dto/business.dto';

const USER = 'user-1';
// Case H3 (resolution 8) autour de 12.61, -7.97 ; son centre est calcule par le service.
const CELL = '885440d71dfffff';

function setup(overrides: { partner?: object | null; tariff?: object | null; trip?: object } = {}) {
  const partner =
    overrides.partner === null
      ? null
      : {
          id: 'p1', name: 'Brooklin', managerName: 'Awa', phone: '+22370000001', email: null,
          address: 'ACI 2000', lat: 12.63, lng: -8.0, status: 'approved', userId: USER,
          user: { isActive: true, email: 'awa@brooklin.ml' },
          ...overrides.partner,
        };
  const tariff =
    overrides.tariff === null
      ? null
      : { cell: CELL, label: 'Faladie Est', price: 1500, ...overrides.tariff };
  const prisma = {
    partner: { findUnique: jest.fn().mockResolvedValue(partner) },
    partnerCellTariff: { findUnique: jest.fn().mockResolvedValue(tariff), findMany: jest.fn() },
    vehicleType: { findFirst: jest.fn().mockResolvedValue({ id: 'vt-moto' }), findMany: jest.fn() },
    trip: { count: jest.fn(), findMany: jest.fn(), aggregate: jest.fn() },
  };
  const trip = {
    id: 't1', clientId: USER, serviceType: 'delivery', status: 'pending', driverId: null, driver: null,
    createdAt: new Date(), estimatedPrice: 1500, finalPrice: null, dropoffAddress: 'Faladie Est',
    acceptedAt: null, driverArrivedAt: null, startedAt: null, completedAt: null, cancelledAt: null,
    cancelReason: null, deliveryConfirmedAt: null, deliveryIssueReported: null,
    vehicleType: { name: 'Moto' }, pickupLat: 12.63, pickupLng: -8, dropoffLat: 12.6, dropoffLng: -7.95,
    pickupAddress: 'ACI 2000',
    deliveryDetails: { recipientName: 'Moussa', recipientPhone: '+22370000002', parcelDescription: 'Burger', isFragile: false, notes: null, payer: 'sender' },
    ...overrides.trip,
  };
  const trips = {
    createTrip: jest.fn().mockResolvedValue({ id: 't1' }),
    getTrip: jest.fn().mockResolvedValue(trip),
    updateStatus: jest.fn().mockResolvedValue({}),
    confirmDelivery: jest.fn().mockResolvedValue({ acknowledged: true }),
  };
  const geolocation = {
    findNearbyDrivers: jest.fn().mockResolvedValue([{ driverId: 'd1' }, { driverId: 'd2' }, { driverId: 'd3' }]),
    getDriverLocation: jest.fn(),
  };
  const presence = { getOnlineDriverIds: jest.fn().mockResolvedValue(['d1', 'd3', 'autre']) };
  const service = new BusinessService(prisma as never, trips as never, geolocation as never, presence as never);
  return { service, prisma, trips, geolocation, presence };
}

const form = {
  cell: CELL, recipientName: 'Moussa', recipientPhone: '+22370000002',
  parcelDescription: 'Burger et boisson',
};

describe('BusinessService', () => {
  it('relance une livraison sans livreur avec les memes informations et le meme lieu', async () => {
    const { service, trips } = setup({
      trip: {
        status: 'cancelled_auto', vehicleTypeId: 'vt-moto', dropoffAddress: '2 sacs, Faladie Est',
        deliveryDetails: { recipientName: 'Moussa', recipientPhone: '+22370000002', originalDescription: '5 kfc', isFragile: true, notes: null, payer: 'recipient' },
      },
    });
    await service.retry(USER, 't1');
    const [, dto, fixed] = trips.createTrip.mock.calls[0];
    expect(dto.dropoff).toEqual({ lat: 12.6, lng: -7.95 });
    expect(dto.dropoffAddress).toBe('2 sacs, Faladie Est');
    expect(dto.parcelDescription).toBe('5 kfc');
    expect(dto.isFragile).toBe(true);
    expect(fixed.payer).toBe('recipient');
    expect(fixed.estimatedPrice).toBe(1500);
  });

  it('refuse de relancer une livraison en cours ou livree', async () => {
    for (const status of ['pending', 'completed', 'cancelled_by_client']) {
      const { service, trips } = setup({ trip: { status } });
      await expect(service.retry(USER, 't1')).rejects.toThrow(BadRequestException);
      expect(trips.createTrip).not.toHaveBeenCalled();
    }
  });

  it('demande la livraison au prix fixe de la case, du depart du partenaire vers le centre de la case', async () => {
    const { service, trips, prisma } = setup();
    await service.createDelivery(USER, { ...form, landmark: 'pres de la mosquee', payer: 'recipient' } as never);

    const [clientId, dto, fixed] = trips.createTrip.mock.calls[0];
    expect(clientId).toBe(USER);
    expect(fixed.estimatedPrice).toBe(1500);
    expect(fixed.payer).toBe('recipient');
    expect(fixed.distanceMeters).toBeGreaterThan(0);
    expect(dto.serviceType).toBe('delivery');
    expect(dto.pickup).toEqual({ lat: 12.63, lng: -8 });
    expect(dto.pickupAddress).toBe('ACI 2000');
    expect(dto.dropoff.lat).toBeCloseTo(12.61, 1);
    expect(dto.dropoff.lng).toBeCloseTo(-7.97, 1);
    expect(dto.dropoffAddress).toBe('pres de la mosquee, Faladie Est');
    expect(prisma.partnerCellTariff.findUnique).toHaveBeenCalledWith({ where: { partnerId_cell: { partnerId: 'p1', cell: CELL } } });
  });

  it('avec la position exacte du destinataire, le prix est celui de la case de cette position', async () => {
    const { service, trips, prisma } = setup();
    await service.createDelivery(USER, { ...form, dropoffLat: 12.64, dropoffLng: -8.0 } as never);
    expect(prisma.partnerCellTariff.findUnique.mock.calls[0][0].where.partnerId_cell.cell).toBe('885440d2bbfffff');
    expect(trips.createTrip.mock.calls[0][1].dropoff).toEqual({ lat: 12.64, lng: -8.0 });
  });

  it('refuse un quartier sans prix pour ce partenaire', async () => {
    const { service, trips } = setup({ tariff: null });
    await expect(service.createDelivery(USER, form as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(trips.createTrip).not.toHaveBeenCalled();
  });

  it('propose chaque quartier une fois par prix', async () => {
    const { service, prisma } = setup();
    prisma.partnerCellTariff.findMany.mockResolvedValue([
      { cell: 'c1', label: 'Badala', price: 700 },
      { cell: 'c2', label: 'Badala', price: 700 },
      { cell: 'c3', label: 'Badala', price: 1000 },
      { cell: 'c4', label: 'ACI 2000', price: 500 },
    ]);
    prisma.vehicleType.findMany.mockResolvedValue([]);
    const { areas } = await service.options(USER);
    expect(areas).toEqual([
      { cell: 'c4', name: 'ACI 2000', price: 500 },
      { cell: 'c1', name: 'Badala', price: 700 },
      { cell: 'c3', name: 'Badala', price: 1000 },
    ]);
  });

  it('refuse une position du destinataire incomplete', async () => {
    const { service } = setup();
    await expect(service.createDelivery(USER, { ...form, dropoffLat: 12.6 } as never)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('bloque un partenaire en attente, suspendu ou dont le compte est coupe', async () => {
    for (const partner of [{ status: 'pending' }, { status: 'suspended' }, { user: { isActive: false, email: 'a@b.ml' } }]) {
      const { service, trips } = setup({ partner });
      await expect(service.createDelivery(USER, form as never)).rejects.toBeInstanceOf(ForbiddenException);
      expect(trips.createTrip).not.toHaveBeenCalled();
    }
    const { service } = setup({ partner: null });
    await expect(service.options(USER)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("ne montre pas la livraison d'un autre partenaire ni une course qui n'est pas une livraison", async () => {
    await expect(setup({ trip: { clientId: 'autre' } }).service.detail(USER, 't1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(setup({ trip: { serviceType: 'ride' } }).service.detail(USER, 't1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('montre le livreur et sa position une fois la course acceptee', async () => {
    const { service, geolocation } = setup({
      trip: {
        status: 'accepted', driverId: 'd1',
        driver: { rating: 4.8, user: { firstName: 'Ibrahim', lastName: 'Traore', phone: '+22371000000' }, vehicle: { brand: 'Yamaha', model: 'Crux', plateNumber: 'AB-1234' } },
      },
    });
    geolocation.getDriverLocation.mockResolvedValue({ lat: 12.62, lng: -8.01 });
    const d = await service.detail(USER, 't1');
    expect(d.driver).toMatchObject({ name: 'Ibrahim Traore', vehicle: 'Yamaha Crux', plateNumber: 'AB-1234', position: { lat: 12.62, lng: -8.01 } });
  });

  it("n'annule qu'avant la recuperation du colis", async () => {
    const ok = setup({ trip: { status: 'accepted' } });
    await ok.service.cancel(USER, 't1', {});
    expect(ok.trips.updateStatus).toHaveBeenCalledWith('t1', USER, 'client', expect.objectContaining({ status: 'cancelled_by_client' }));

    for (const status of ['in_progress', 'completed', 'cancelled_by_driver']) {
      const s = setup({ trip: { status } });
      await expect(s.service.cancel(USER, 't1', {})).rejects.toBeInstanceOf(BadRequestException);
      expect(s.trips.updateStatus).not.toHaveBeenCalled();
    }
  });

  it('ne confirme pas la reception de la livraison de quelqu un d autre', async () => {
    const { service, trips } = setup({ trip: { clientId: 'autre' } });
    await expect(service.confirm(USER, 't1')).rejects.toBeInstanceOf(NotFoundException);
    expect(trips.confirmDelivery).not.toHaveBeenCalled();
  });

  it('ne compte que les livreurs proches et connectes, sans donner leur identite', async () => {
    const { service } = setup();
    expect(await service.nearbyDrivers(USER)).toEqual({ count: 2, radiusKm: 5 });
  });

  it('cherche le vehicule qui fera la livraison, pas n\'importe quel chauffeur', async () => {
    const { service, geolocation, prisma } = setup();
    prisma.vehicleType.findFirst.mockResolvedValue({ id: 'moto' });
    await service.nearbyDrivers(USER);
    expect(geolocation.findNearbyDrivers.mock.calls[0][3]).toBe('moto');
  });

  it('estime une distance par la route plus longue que la ligne droite', () => {
    const meters = straightLineMeters(12.63, -8.0, 12.63, -7.99);
    expect(meters).toBeGreaterThan(1000);
    expect(meters).toBeLessThan(1200);
    expect(estimateRoute(meters).distanceMeters).toBeGreaterThan(meters);
  });
});

describe('chiffres par periode', () => {
  it('sans periode : le mois en cours, comme avant', async () => {
    const { service, prisma } = setup();
    prisma.trip.count.mockResolvedValue(2);
    prisma.trip.aggregate.mockResolvedValue({ _sum: { finalPrice: 4500 } });
    const result = await service.summary(USER);
    const where = prisma.trip.aggregate.mock.calls[0][0].where;
    expect(where.completedAt.gte.getUTCDate()).toBe(1);
    expect(where.completedAt.lt).toBeUndefined();
    expect(result).toMatchObject({ completed: 2, spent: 4500, completedThisMonth: 2, spentThisMonth: 4500 });
  });

  it('avec une periode : borne basse incluse, borne haute exclue', async () => {
    const { service, prisma } = setup();
    prisma.trip.count.mockResolvedValue(1);
    prisma.trip.aggregate.mockResolvedValue({ _sum: { finalPrice: null } });
    const result = await service.summary(USER, '2026-12-16T00:00:00.000Z', '2026-12-17T00:00:00.000Z');
    const where = prisma.trip.aggregate.mock.calls[0][0].where;
    expect(where.completedAt).toEqual({ gte: new Date('2026-12-16T00:00:00.000Z'), lt: new Date('2026-12-17T00:00:00.000Z') });
    expect(result.spent).toBe(0);
    expect(result.to).toBe('2026-12-17T00:00:00.000Z');
  });

  it('refuse une periode incomplete, illisible, inversee ou trop longue', () => {
    expect(() => parsePeriod('2026-12-16T00:00:00Z')).toThrow(BadRequestException);
    expect(() => parsePeriod('n importe quoi', '2026-12-17T00:00:00Z')).toThrow(BadRequestException);
    expect(() => parsePeriod('2026-12-17T00:00:00Z', '2026-12-16T00:00:00Z')).toThrow(BadRequestException);
    expect(() => parsePeriod('2020-01-01T00:00:00Z', '2026-01-01T00:00:00Z')).toThrow(BadRequestException);
  });
});

describe('CreateBusinessDeliveryDto', () => {
  const errors = async (plain: object) =>
    (await validate(plainToInstance(CreateBusinessDeliveryDto, plain))).map((e) => e.property);

  it('accepte le formulaire minimal et un point de repere vide', async () => {
    expect(await errors({ ...form })).toEqual([]);
    expect(await errors({ ...form, landmark: '', notes: '  ' })).toEqual([]);
  });

  it('refuse un telephone invalide, un quartier non UUID ou un payeur inconnu', async () => {
    expect(await errors({ ...form, recipientPhone: '12' })).toContain('recipientPhone');
    expect(await errors({ ...form, cell: 'abc' })).toContain('cell');
    expect(await errors({ ...form, payer: 'chauffeur' })).toContain('payer');
  });
});
