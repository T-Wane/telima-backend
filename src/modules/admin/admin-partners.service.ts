import { randomInt } from 'crypto';
import * as bcrypt from 'bcrypt';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { isTariffCell } from '../pricing/h3-cell';
import { CreatePartnerDto, SetPartnerAccessDto, TariffItemDto, UpdatePartnerDto } from './dto/partner.dto';

// Sans 0/O, 1/l/I : le mot de passe est dicte ou envoye par WhatsApp.
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generatePassword = (length = 10) =>
  Array.from({ length }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join('');

const ACCESS_SELECT = { email: true, isActive: true } as const;

// Partenaires Flash Business : leur position de depart et leurs prix fixes par case H3 d'arrivee.
@Injectable()
export class AdminPartnersService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const partners = await this.prisma.partner.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { cellTariffs: true } }, user: { select: ACCESS_SELECT } },
    });
    return partners.map(({ _count, user, ...p }) => ({ ...p, access: user, tariffCount: _count.cellTariffs }));
  }

  async get(id: string) {
    const partner = await this.prisma.partner.findUnique({
      where: { id },
      include: {
        cellTariffs: { orderBy: { label: 'asc' } },
        // Anciens prix par zone dessinee : l'admin peut les reprendre en cases, ils ne servent plus a commander.
        tariffs: { orderBy: { createdAt: 'asc' }, include: { zone: { select: { name: true } } } },
        user: { select: ACCESS_SELECT },
      },
    });
    if (!partner) throw new NotFoundException('Partenaire introuvable');
    const { cellTariffs, tariffs, user, ...rest } = partner;
    return {
      ...rest,
      access: user,
      tariffs: cellTariffs.map((t) => ({ cell: t.cell, label: t.label, price: Number(t.price) })),
      legacyTariffs: tariffs.map((t) => ({ zoneId: t.zoneId, name: t.zone.name, price: Number(t.price) })),
    };
  }

  create(dto: CreatePartnerDto) {
    return this.prisma.partner.create({ data: this.clean(dto) });
  }

  async update(id: string, dto: UpdatePartnerDto) {
    await this.ensure(id);
    return this.prisma.partner.update({ where: { id }, data: this.clean(dto) });
  }

  async remove(id: string) {
    const partner = await this.ensure(id);
    // Le compte de connexion n'est pas supprime (il garde l'historique de ses livraisons) mais coupe.
    // Son email est libere : une entreprise refusee puis acceptee doit pouvoir se reinscrire.
    if (partner.userId) {
      await this.prisma.user.update({ where: { id: partner.userId }, data: { isActive: false, email: null } });
    }
    await this.prisma.partner.delete({ where: { id } });
    return { deleted: true };
  }

  // Cree (ou renouvelle) l'acces du partenaire a l'espace Flash Business.
  // Le mot de passe n'est montre qu'ici, une seule fois : il n'est jamais relisible ensuite.
  async setAccess(id: string, dto: SetPartnerAccessDto) {
    const partner = await this.ensure(id);
    const email = dto.email.trim();
    const taken = await this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: 'insensitive' },
        ...(partner.userId ? { id: { not: partner.userId } } : {}),
      },
      select: { id: true },
    });
    if (taken) throw new ConflictException('Cet email est deja utilise par un autre compte.');

    const password = dto.password ?? generatePassword();
    const passwordHash = await bcrypt.hash(password, 10);
    if (partner.userId) {
      await this.prisma.user.update({
        where: { id: partner.userId },
        data: { email, passwordHash, isActive: true },
      });
    } else {
      const user = await this.prisma.user.create({
        data: {
          role: UserRole.business,
          // Telephone interne unique : ce compte ne se connecte pas par SMS.
          phone: `partner:${partner.id}`,
          firstName: partner.managerName,
          lastName: partner.name,
          email,
          passwordHash,
          isActive: true,
        },
      });
      await this.prisma.partner.update({ where: { id }, data: { userId: user.id } });
    }
    return { email, password, generated: dto.password == null };
  }

  async revokeAccess(id: string) {
    const partner = await this.ensure(id);
    if (partner.userId) {
      await this.prisma.user.update({ where: { id: partner.userId }, data: { isActive: false } });
    }
    return { revoked: true };
  }

  async setTariffs(id: string, tariffs: TariffItemDto[]) {
    await this.ensure(id);
    const cells = tariffs.map((t) => t.cell);
    if (new Set(cells).size !== cells.length) {
      throw new BadRequestException('Une zone ne peut avoir qu\'un seul prix');
    }
    if (!cells.every(isTariffCell)) {
      throw new BadRequestException('Une des zones choisies n\'existe pas');
    }
    await this.prisma.$transaction([
      this.prisma.partnerCellTariff.deleteMany({ where: { partnerId: id } }),
      this.prisma.partnerCellTariff.createMany({
        data: tariffs.map((t) => ({ partnerId: id, cell: t.cell, label: t.label.trim(), price: t.price })),
      }),
    ]);
    return { count: tariffs.length };
  }

  private async ensure(id: string) {
    const partner = await this.prisma.partner.findUnique({
      where: { id },
      select: { id: true, name: true, managerName: true, userId: true },
    });
    if (!partner) throw new NotFoundException('Partenaire introuvable');
    return partner;
  }

  private clean<T extends object>(dto: T): T {
    // Les chaines vides deviennent "absent" (un email vide n'est pas un email).
    const out = { ...dto } as Record<string, unknown>;
    for (const key of ['email', 'activityType', 'notes']) {
      if (typeof out[key] === 'string' && (out[key] as string).trim() === '') out[key] = null;
      else if (typeof out[key] === 'string') out[key] = (out[key] as string).trim();
    }
    return out as T;
  }
}
