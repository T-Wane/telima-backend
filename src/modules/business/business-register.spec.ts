import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ConflictException } from '@nestjs/common';
import { BusinessService } from './business.service';
import { RegisterBusinessDto } from './dto/register.dto';

const dto = {
  name: 'Brooklin', managerName: 'Awa', phone: '+22370000001', email: 'awa@brooklin.test',
  password: 'motdepasse-test', address: 'ACI 2000', lat: 12.63, lng: -8.0,
};

function setup(existing: object | null = null) {
  const tx = {
    partner: { create: jest.fn().mockResolvedValue({ id: 'p1' }), update: jest.fn() },
    user: { create: jest.fn().mockResolvedValue({ id: 'u1' }) },
  };
  const prisma = {
    user: { findFirst: jest.fn().mockResolvedValue(existing) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { service: new BusinessService(prisma as never, {} as never, {} as never, {} as never), prisma, tx };
}

describe('Inscription d une entreprise', () => {
  it('cree une entreprise en attente avec son compte, sans jamais garder le mot de passe en clair', async () => {
    const { service, tx } = setup();
    await expect(service.register(dto)).resolves.toEqual({ status: 'pending' });
    expect(tx.partner.create.mock.calls[0][0].data.status).toBe('pending');
    const user = tx.user.create.mock.calls[0][0].data;
    expect(user.role).toBe('business');
    expect(user.phone).toBe('partner:p1');
    expect(user.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(JSON.stringify(tx.user.create.mock.calls)).not.toContain(dto.password);
    expect(tx.partner.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { userId: 'u1' } });
  });

  it('refuse un email deja utilise', async () => {
    const { service, prisma } = setup({ id: 'autre' });
    await expect(service.register(dto)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuse un formulaire incomplet et tout champ qui choisirait le statut', async () => {
    const bad = plainToInstance(RegisterBusinessDto, { ...dto, password: 'court', phone: 'abc' });
    const errors = (await validate(bad)).map((e) => e.property).sort();
    expect(errors).toEqual(['password', 'phone']);
    const sneaky = plainToInstance(RegisterBusinessDto, { ...dto, status: 'approved' });
    const refused = await validate(sneaky, { whitelist: true, forbidNonWhitelisted: true });
    expect(refused.map((e) => e.property)).toContain('status');
  });

  it('accepte un numero ecrit avec des espaces', async () => {
    const ok = plainToInstance(RegisterBusinessDto, { ...dto, phone: '70 00 00 01' });
    expect(await validate(ok)).toHaveLength(0);
    expect(ok.phone).toBe('70000001');
  });
});
