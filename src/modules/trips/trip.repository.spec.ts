import { TripRepository } from './trip.repository';

describe('TripRepository - coordonnees dans les listes', () => {
  function setup(rows: { id: string }[], coords: object[]) {
    const prisma = {
      trip: {
        findMany: jest.fn().mockResolvedValue(rows),
        count: jest.fn().mockResolvedValue(rows.length),
      },
      $queryRaw: jest.fn().mockResolvedValue(coords),
    };
    return { repo: new TripRepository(prisma as never), prisma };
  }

  it("ajoute le depart et l'arrivee a chaque course de l'historique du client", async () => {
    const { repo, prisma } = setup(
      [{ id: 't1' }, { id: 't2' }],
      [{ id: 't1', pickupLat: 12.62, pickupLng: -8.03, dropoffLat: 12.58, dropoffLng: -8.0 }],
    );
    const { data, total } = await repo.findManyByClient('c1', 0, 20);
    expect(total).toBe(2);
    expect(data[0]).toMatchObject({ id: 't1', pickupLat: 12.62, dropoffLng: -8.0 });
    // une course sans coordonnees reste renvoyee telle quelle
    expect(data[1]).toEqual({ id: 't2' });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it("n'interroge pas la base des coordonnees quand la liste est vide", async () => {
    const { repo, prisma } = setup([], []);
    const { data } = await repo.findManyByClient('c1', 0, 20);
    expect(data).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("ajoute aussi les coordonnees a l'historique du chauffeur", async () => {
    const { repo } = setup(
      [{ id: 't1', client: { id: 'u', firstName: 'A', lastName: 'B', phone: '1', partnerAccount: null } } as never],
      [{ id: 't1', pickupLat: 1, pickupLng: 2, dropoffLat: 3, dropoffLng: 4 }],
    );
    const { data } = await repo.findManyByDriver('d1', 0, 20);
    expect(data[0]).toMatchObject({ pickupLat: 1, dropoffLat: 3, client: { phone: '1' } });
  });

  it("renvoie quand meme la liste si la lecture des coordonnees echoue", async () => {
    const { repo, prisma } = setup([{ id: 't1' }], []);
    prisma.$queryRaw.mockRejectedValue(new Error('boom'));
    const { data } = await repo.findManyByClient('c1', 0, 20);
    expect(data).toEqual([{ id: 't1' }]);
  });
});
