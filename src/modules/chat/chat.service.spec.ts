import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SenderRole } from '@prisma/client';
import { ChatService } from './chat.service';

function setup(trip: object | null) {
  const prisma = {
    trip: { findUnique: jest.fn().mockResolvedValue(trip) },
    chatMessage: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'm1', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const broadcast = { emitToTrip: jest.fn() };
  const events = { emit: jest.fn() };
  const service = new ChatService(prisma as never, {} as never, broadcast as never, events as never);
  return { service, prisma, broadcast, events };
}

const trip = { clientId: 'u-client', driver: { userId: 'u-driver' } };

describe('ChatService', () => {
  it("fixe le role d'apres la course, pas d'apres l'indication de l'appli", async () => {
    const { service, prisma } = setup(trip);
    // Un compte "chauffeur" qui commande dans l'appli client : l'appli (ou son role) dit "driver", mais il est le client.
    await service.createMessage('t1', 'u-client', SenderRole.driver, 'hello');
    expect(prisma.chatMessage.create.mock.calls[0][0].data.senderRole).toBe(SenderRole.client);

    await service.createMessage('t1', 'u-driver', SenderRole.client, 'ok');
    expect(prisma.chatMessage.create.mock.calls[1][0].data.senderRole).toBe(SenderRole.driver);
  });

  it('diffuse le message avec son role dans la salle de la course', async () => {
    const { service, broadcast, events } = setup(trip);
    await service.createMessage('t1', 'u-client', SenderRole.driver, 'hello');
    expect(broadcast.emitToTrip).toHaveBeenCalledWith('t1', expect.any(String), expect.objectContaining({ senderRole: SenderRole.client }));
    expect(events.emit.mock.calls[0][1]).toMatchObject({ senderRole: 'client' });
  });

  it("garde l'indication de l'appli si la meme personne est client et chauffeur (essai en solo)", async () => {
    const { service, prisma } = setup({ clientId: 'u1', driver: { userId: 'u1' } });
    await service.createMessage('t1', 'u1', SenderRole.driver, 'test');
    expect(prisma.chatMessage.create.mock.calls[0][0].data.senderRole).toBe(SenderRole.driver);
  });

  it("refuse quelqu'un qui ne participe pas a la course, un message vide et une course inconnue", async () => {
    const { service, prisma } = setup(trip);
    await expect(service.createMessage('t1', 'intrus', SenderRole.client, 'x')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getMessages('t1', 'intrus')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.createMessage('t1', 'u-client', SenderRole.client)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.chatMessage.create).not.toHaveBeenCalled();
    await expect(setup(null).service.createMessage('t1', 'u-client', SenderRole.client, 'x')).rejects.toBeInstanceOf(BadRequestException);
  });
});
