import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Partner, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { findZone, parsePolygon } from '../pricing/zone-geometry';
import { CreatePartnerDto, TariffItemDto, UpdatePartnerDto } from './dto/partner.dto';

type OriginZone = { id: string; name: string } | null;

// Partenaires Flash Business : leur position de depart et leurs prix fixes par quartier d'arrivee.
@Injectable()
export class AdminPartnersService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const [partners, zones] = await Promise.all([
      this.prisma.partner.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { tariffs: true } } },
      }),
      this.activeZones(),
    ]);
    return partners.map(({ _count, ...p }) => ({
      ...p,
      tariffCount: _count.tariffs,
      originZone: this.originZone(p, zones),
    }));
  }

  async get(id: string) {
    const partner = await this.prisma.partner.findUnique({
      where: { id },
      include: { tariffs: { orderBy: { createdAt: 'asc' } } },
    });
    if (!partner) throw new NotFoundException('Partenaire introuvable');
    const zones = await this.activeZones();
    const { tariffs, ...rest } = partner;
    return {
      ...rest,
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
    await this.ensure(id);
    await this.prisma.partner.delete({ where: { id } });
    return { deleted: true };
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
    const exists = await this.prisma.partner.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException('Partenaire introuvable');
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
