import { randomInt } from 'crypto';
import * as bcrypt from 'bcrypt';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Partner, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { findZone, parsePolygon } from '../pricing/zone-geometry';
import { CreatePartnerDto, SetPartnerAccessDto, TariffItemDto, UpdatePartnerDto } from './dto/partner.dto';

type OriginZone = { id: string; name: string } | null;

// Sans 0/O, 1/l/I : le mot de passe est dicte ou envoye par WhatsApp.
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generatePassword = (length = 10) =>
  Array.from({ length }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join('');

const ACCESS_SELECT = { email: true, isActive: true } as const;

// Partenaires Flash Business : leur position de depart et leurs prix fixes par quartier d'arrivee.
@Injectable()
export class AdminPartnersService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const [partners, zones] = await Promise.all([
      this.prisma.partner.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { tariffs: true } }, user: { select: ACCESS_SELECT } },
      }),
      this.activeZones(),
    ]);
    return partners.map(({ _count, user, ...p }) => ({
      ...p,
      access: user,
      tariffCount: _count.tariffs,
      originZone: this.originZone(p, zones),
    }));
  }

  async get(id: string) {
    const partner = await this.prisma.partner.findUnique({
      where: { id },
      include: { tariffs: { orderBy: { createdAt: 'asc' } }, user: { select: ACCESS_SELECT } },
    });
    if (!partner) throw new NotFoundException('Partenaire introuvable');
    const zones = await this.activeZones();
    const { tariffs, user, ...rest } = partner;
    return {
      ...rest,
      access: user,
      originZone: this.originZone(partner, zones),
      tariffs: tariffs.map((t) => ({ zoneId: t.zoneId, price: Number(t.price) })),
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
    const zoneIds = tariffs.map((t) => t.zoneId);
    if (new Set(zoneIds).size !== zoneIds.length) {
      throw new BadRequestException('Un quartier ne peut avoir qu\'un seul prix');
    }
    if (zoneIds.length > 0) {
      const found = await this.prisma.serviceZone.count({ where: { id: { in: zoneIds } } });
      if (found !== zoneIds.length) {
        throw new BadRequestException('Un des quartiers choisis n\'existe plus');
      }
    }
    await this.prisma.$transaction([
      this.prisma.partnerTariff.deleteMany({ where: { partnerId: id } }),
      this.prisma.partnerTariff.createMany({
        data: tariffs.map((t) => ({ partnerId: id, zoneId: t.zoneId, price: t.price })),
      }),
    ]);
    return { count: tariffs.length };
  }

  // Prix fixe d'un partenaire vers un quartier : null si ce quartier n'est pas desservi.
  async priceFor(partnerId: string, zoneId: string): Promise<number | null> {
    const tariff = await this.prisma.partnerTariff.findUnique({
      where: { partnerId_zoneId: { partnerId, zoneId } },
    });
    return tariff ? Number(tariff.price) : null;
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

  private activeZones() {
    return this.prisma.serviceZone.findMany({ where: { isActive: true } });
  }

  // Quartier (zone) qui contient la position du partenaire : son point de depart tarifaire.
  private originZone(
    partner: Pick<Partner, 'lat' | 'lng'>,
    zones: Prisma.ServiceZoneGetPayload<object>[],
  ): OriginZone {
    const zone = findZone(
      zones.map((z) => ({ ...z, polygon: parsePolygon(z.polygon) })),
      partner.lat,
      partner.lng,
    );
    return zone ? { id: zone.id, name: zone.name } : null;
  }
}
