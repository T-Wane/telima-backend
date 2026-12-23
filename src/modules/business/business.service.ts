import * as bcrypt from 'bcrypt';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PartnerStatus, Prisma, TripStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { GeolocationService } from '../geolocation/geolocation.service';
import { PresenceService } from '../events/services/presence.service';
import { DispatchConstants } from '../dispatch/dispatch.constants';
import { cellCenter, cellOf } from '../pricing/h3-cell';
import { TripsService } from '../trips/trips.service';
import { CreateTripDto } from '../trips/dto/create-trip.dto';
import { CancelBusinessDeliveryDto, CreateBusinessDeliveryDto } from './dto/business.dto';
import { RegisterBusinessDto } from './dto/register.dto';

export type DeliveryGroup = 'active' | 'completed' | 'cancelled';

const GROUPS: Record<DeliveryGroup, TripStatus[]> = {
  active: [TripStatus.pending, TripStatus.accepted, TripStatus.driver_arriving, TripStatus.in_progress],
  completed: [TripStatus.completed],
  cancelled: [TripStatus.cancelled_by_client, TripStatus.cancelled_by_driver, TripStatus.cancelled_auto],
};
// Tant que le livreur n'a pas recupere le colis, le partenaire peut encore annuler.
const CANCELLABLE: TripStatus[] = [TripStatus.pending, TripStatus.accepted, TripStatus.driver_arriving];
// Livraisons que le partenaire peut relancer en un clic : aucun livreur ne l'a menee.
const RETRYABLE: TripStatus[] = [TripStatus.cancelled_auto, TripStatus.cancelled_by_driver];
const TRACKED: TripStatus[] = [TripStatus.accepted, TripStatus.driver_arriving, TripStatus.in_progress];

// Distance a vol d'oiseau en metres.
const MAX_PERIOD_DAYS = 800;

// Periode des chiffres : "from" inclus, "to" exclu (dates ISO). Aucune des deux : le mois en cours.
export function parsePeriod(from?: string, to?: string, now: Date = new Date()): { start: Date; end: Date | null } {
  if (!from && !to) {
    const start = new Date(now);
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end: null };
  }
  if (!from || !to) throw new BadRequestException('Indiquez le début et la fin de la période.');
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('Période invalide.');
  if (end <= start) throw new BadRequestException('La fin de la période doit suivre son début.');
  if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_PERIOD_DAYS) {
    throw new BadRequestException('Période trop longue (2 ans au maximum).');
  }
  return { start, end };
}

export function straightLineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// Estimation transmise au livreur : le prix est fixe, la distance ne sert qu'a l'information.
export function estimateRoute(meters: number) {
  const roadMeters = Math.round(meters * 1.4);
  return { distanceMeters: roadMeters, durationSeconds: Math.round(roadMeters / (25000 / 3600)) };
}

const fullName = (u: { firstName: string | null; lastName: string | null }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Livreur';

const LIST_INCLUDE = {
  deliveryDetails: true,
  vehicleType: { select: { id: true, name: true } },
  driver: { select: { user: { select: { firstName: true, lastName: true } } } },
} satisfies Prisma.TripInclude;

// Espace Flash Business : un partenaire demande et suit ses livraisons. Il ne voit que les siennes.
@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly trips: TripsService,
    private readonly geolocation: GeolocationService,
    private readonly presence: PresenceService,
  ) {}

  // Une entreprise demande un compte. Elle peut se connecter, mais ne peut rien commander
  // tant que Flash n'a pas fixe ses prix et valide sa demande.
  async register(dto: RegisterBusinessDto) {
    const taken = await this.prisma.user.findFirst({
      where: { email: { equals: dto.email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (taken) throw new ConflictException('Un compte existe deja avec cet email.');

    const passwordHash = await bcrypt.hash(dto.password, 10);
    await this.prisma.$transaction(async (tx) => {
      const partner = await tx.partner.create({
        data: {
          name: dto.name,
          managerName: dto.managerName,
          phone: dto.phone,
          email: dto.email,
          activityType: dto.activityType || null,
          address: dto.address,
          lat: dto.lat,
          lng: dto.lng,
          status: PartnerStatus.pending,
        },
      });
      const user = await tx.user.create({
        data: {
          role: UserRole.business,
          // Telephone interne unique : ce compte ne se connecte pas par SMS.
          phone: `partner:${partner.id}`,
          firstName: dto.managerName,
          lastName: dto.name,
          email: dto.email,
          passwordHash,
          isActive: true,
        },
      });
      await tx.partner.update({ where: { id: partner.id }, data: { userId: user.id } });
    });
    return { status: PartnerStatus.pending };
  }

  // Le partenaire lie au compte connecte. Un compte desactive est refuse a chaque appel.
  private async partnerOf(userId: string) {
    const partner = await this.prisma.partner.findUnique({
      where: { userId },
      include: { user: { select: { isActive: true, email: true } } },
    });
    if (!partner || !partner.user?.isActive) {
      throw new ForbiddenException("Ce compte n'est plus actif. Contactez Flash.");
    }
    return partner;
  }

  private async approvedPartnerOf(userId: string) {
    const partner = await this.partnerOf(userId);
    if (partner.status === 'pending') {
      throw new ForbiddenException("Votre entreprise n'est pas encore validee par Flash.");
    }
    if (partner.status === 'suspended') {
      throw new ForbiddenException('Votre acces est suspendu. Contactez Flash.');
    }
    return partner;
  }

  async me(userId: string) {
    const p = await this.partnerOf(userId);
    return {
      id: p.id,
      name: p.name,
      managerName: p.managerName,
      phone: p.phone,
      email: p.user?.email ?? p.email,
      address: p.address,
      lat: p.lat,
      lng: p.lng,
      status: p.status,
    };
  }

  // Ce que le formulaire "Livrer un client" propose : les quartiers desservis avec LEUR prix.
  // Un quartier dont toutes les cases ont le meme prix n'apparait qu'une fois.
  async options(userId: string) {
    const partner = await this.approvedPartnerOf(userId);
    const [tariffs, vehicleTypes] = await Promise.all([
      this.prisma.partnerCellTariff.findMany({ where: { partnerId: partner.id }, orderBy: { cell: 'asc' } }),
      this.prisma.vehicleType.findMany({
        where: { serviceType: 'delivery', isActive: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const seen = new Map<string, { cell: string; name: string; price: number }>();
    for (const t of tariffs) {
      const key = `${t.label}|${Number(t.price)}`;
      if (!seen.has(key)) seen.set(key, { cell: t.cell, name: t.label, price: Number(t.price) });
    }
    const areas = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr') || a.price - b.price);
    return { areas, vehicleTypes };
  }

  // Nombre de livreurs disponibles autour du partenaire (pas leurs noms : ils restent prives).
  // "Disponible" = connecte en ce moment (signal toutes les 30 s) avec le vehicule de la livraison :
  // is_online seul restait vrai, appli fermee, apres un redemarrage du serveur.
  async nearbyDrivers(userId: string, vehicleTypeId?: string) {
    const partner = await this.approvedPartnerOf(userId);
    const radiusKm = DispatchConstants.SearchRadiusMeters / 1000;
    const vehicleType = await this.deliveryVehicleType(vehicleTypeId);
    if (!vehicleType) return { count: 0, radiusKm };
    const drivers = await this.geolocation.findNearbyDrivers(
      { lat: partner.lat, lng: partner.lng },
      DispatchConstants.SearchRadiusMeters,
      'delivery',
      vehicleType.id,
    );
    const connected = new Set(await this.presence.getOnlineDriverIds());
    const count = new Set(drivers.map((d) => d.driverId).filter((id) => connected.has(id))).size;
    return { count, radiusKm };
  }

  // Vehicule demande, sinon le type de livraison le moins cher.
  private deliveryVehicleType(vehicleTypeId?: string) {
    return vehicleTypeId
      ? this.prisma.vehicleType.findFirst({
          where: { id: vehicleTypeId, serviceType: 'delivery', isActive: true },
        })
      : this.prisma.vehicleType.findFirst({
          where: { serviceType: 'delivery', isActive: true },
          orderBy: { baseFare: 'asc' },
        });
  }

  async createDelivery(userId: string, dto: CreateBusinessDeliveryDto, keptAddress?: string) {
    const partner = await this.approvedPartnerOf(userId);

    if ((dto.dropoffLat == null) !== (dto.dropoffLng == null)) {
      throw new BadRequestException('La position du destinataire est incomplete.');
    }
    // Avec la position exacte du destinataire, c'est sa case qui fait foi ; sinon la case choisie.
    const cell = dto.dropoffLat != null && dto.dropoffLng != null ? cellOf(dto.dropoffLat, dto.dropoffLng) : dto.cell;
    const tariff = await this.prisma.partnerCellTariff.findUnique({
      where: { partnerId_cell: { partnerId: partner.id, cell } },
    });
    if (!tariff) {
      throw new BadRequestException("Ce quartier n'est pas desservi pour votre entreprise.");
    }

    const vehicleType = await this.deliveryVehicleType(dto.vehicleTypeId);
    if (!vehicleType) throw new BadRequestException('Aucun type de livraison disponible pour le moment.');

    const dropoff =
      dto.dropoffLat != null && dto.dropoffLng != null
        ? { lat: dto.dropoffLat, lng: dto.dropoffLng }
        : cellCenter(tariff.cell);
    const route = estimateRoute(straightLineMeters(partner.lat, partner.lng, dropoff.lat, dropoff.lng));

    const tripDto: CreateTripDto = {
      serviceType: 'delivery',
      vehicleTypeId: vehicleType.id,
      pickup: { lat: partner.lat, lng: partner.lng },
      pickupAddress: partner.address,
      dropoff,
      dropoffAddress: keptAddress ?? (dto.landmark ? `${dto.landmark}, ${tariff.label}` : tariff.label),
      recipientName: dto.recipientName.trim(),
      recipientPhone: dto.recipientPhone,
      parcelDescription: dto.parcelDescription.trim(),
      isFragile: dto.isFragile ?? false,
      notes: dto.notes ?? undefined,
    };
    const trip = await this.trips.createTrip(userId, tripDto, {
      estimatedPrice: Number(tariff.price),
      payer: dto.payer ?? 'sender',
      ...route,
    });
    return this.detail(userId, trip.id);
  }

  // Relance une livraison restee sans livreur : memes informations, au prix actuel du quartier.
  async retry(userId: string, tripId: string) {
    await this.approvedPartnerOf(userId);
    const trip = await this.ownTrip(userId, tripId);
    if (!RETRYABLE.includes(trip.status)) {
      throw new BadRequestException('Seule une livraison restee sans livreur peut etre relancee.');
    }
    const details = trip.deliveryDetails;
    const { dropoffLat, dropoffLng } = trip as { dropoffLat?: number; dropoffLng?: number };
    if (!details || dropoffLat == null || dropoffLng == null) {
      throw new BadRequestException('Impossible de relancer cette livraison : recommencez depuis « Livrer un client ».');
    }
    return this.createDelivery(
      userId,
      {
        cell: cellOf(dropoffLat, dropoffLng),
        dropoffLat,
        dropoffLng,
        vehicleTypeId: trip.vehicleTypeId,
        recipientName: details.recipientName,
        recipientPhone: details.recipientPhone,
        parcelDescription: details.originalDescription ?? '',
        isFragile: details.isFragile,
        payer: details.payer === 'recipient' ? 'recipient' : 'sender',
        notes: details.notes ?? undefined,
      },
      trip.dropoffAddress,
    );
  }

  async list(userId: string, group: DeliveryGroup | undefined, page = 1, limit = 20) {
    await this.approvedPartnerOf(userId);
    const where: Prisma.TripWhereInput = {
      clientId: userId,
      serviceType: 'delivery',
      ...(group ? { status: { in: GROUPS[group] } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.trip.count({ where }),
      this.prisma.trip.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: LIST_INCLUDE,
      }),
    ]);
    return {
      data: rows.map((t) => ({ ...this.view(t), driverName: t.driver ? fullName(t.driver.user) : null })),
      total,
      page,
      limit,
    };
  }

  // Chiffres de la periode demandee [from, to[ ; sans periode, le mois en cours. Les livraisons
  // "en cours" sont celles de maintenant : elles ne dependent pas de la periode.
  async summary(userId: string, from?: string, to?: string) {
    await this.approvedPartnerOf(userId);
    const { start, end } = parsePeriod(from, to);
    const base = { clientId: userId, serviceType: 'delivery' as const };
    const done = { ...base, status: TripStatus.completed, completedAt: { gte: start, ...(end ? { lt: end } : {}) } };
    const [active, completed, spent] = await Promise.all([
      this.prisma.trip.count({ where: { ...base, status: { in: GROUPS.active } } }),
      this.prisma.trip.count({ where: done }),
      this.prisma.trip.aggregate({ where: done, _sum: { finalPrice: true } }),
    ]);
    const total = Number(spent._sum.finalPrice ?? 0);
    // completedThisMonth / spentThisMonth : anciens noms, gardes pour un tableau de bord pas encore mis a jour.
    return {
      active,
      completed,
      spent: total,
      from: start.toISOString(),
      to: end ? end.toISOString() : null,
      completedThisMonth: completed,
      spentThisMonth: total,
    };
  }

  // Detail d'une livraison, avec le livreur et sa position tant que la course est en cours.
  async detail(userId: string, tripId: string) {
    await this.approvedPartnerOf(userId);
    const trip = await this.ownTrip(userId, tripId);
    let driverPosition: { lat: number; lng: number } | null = null;
    if (trip.driverId && TRACKED.includes(trip.status)) {
      driverPosition = await this.geolocation.getDriverLocation(trip.driverId).catch(() => null);
    }
    return {
      ...this.view(trip),
      pickup: { lat: trip.pickupLat, lng: trip.pickupLng, address: trip.pickupAddress },
      dropoff: { lat: trip.dropoffLat, lng: trip.dropoffLng, address: trip.dropoffAddress },
      driver: trip.driver
        ? {
            name: fullName(trip.driver.user),
            phone: trip.driver.user.phone,
            rating: trip.driver.rating,
            vehicle: trip.driver.vehicle
              ? [trip.driver.vehicle.brand, trip.driver.vehicle.model].filter(Boolean).join(' ')
              : null,
            plateNumber: trip.driver.vehicle?.plateNumber ?? null,
            position: driverPosition,
          }
        : null,
    };
  }

  async cancel(userId: string, tripId: string, dto: CancelBusinessDeliveryDto) {
    await this.approvedPartnerOf(userId);
    const trip = await this.ownTrip(userId, tripId);
    if (!CANCELLABLE.includes(trip.status)) {
      throw new BadRequestException('Cette livraison ne peut plus etre annulee.');
    }
    await this.trips.updateStatus(tripId, userId, 'client', {
      status: TripStatus.cancelled_by_client,
      cancelReason: dto.reason ?? 'Annulee par le partenaire',
    });
    return this.detail(userId, tripId);
  }

  // Le destinataire a bien recu le colis (la course doit etre terminee).
  async confirm(userId: string, tripId: string) {
    await this.approvedPartnerOf(userId);
    await this.ownTrip(userId, tripId);
    await this.trips.confirmDelivery(tripId, userId);
    return this.detail(userId, tripId);
  }

  private async ownTrip(userId: string, tripId: string) {
    const trip = await this.trips.getTrip(tripId);
    // Meme message qu'une livraison inexistante : on ne revele pas celles des autres.
    if (trip.clientId !== userId || trip.serviceType !== 'delivery') {
      throw new NotFoundException('Livraison introuvable');
    }
    return trip;
  }

  // Forme renvoyee au site : seulement ce qui sert au partenaire.
  private view(t: {
    id: string;
    status: TripStatus;
    createdAt: Date;
    estimatedPrice: Prisma.Decimal | null;
    finalPrice: Prisma.Decimal | null;
    dropoffAddress: string;
    acceptedAt: Date | null;
    driverArrivedAt: Date | null;
    startedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    cancelReason: string | null;
    deliveryConfirmedAt: Date | null;
    deliveryIssueReported: string | null;
    deliveryDetails: {
      recipientName: string;
      recipientPhone: string;
      parcelDescription: string | null;
      // Present sur le detail : la saisie du partenaire, sans les consignes ajoutees pour le chauffeur.
      originalDescription?: string | null;
      isFragile: boolean;
      notes: string | null;
      payer: string;
    } | null;
    vehicleType: { name: string };
  }) {
    const d = t.deliveryDetails;
    return {
      id: t.id,
      status: t.status,
      createdAt: t.createdAt,
      price: Number(t.finalPrice ?? t.estimatedPrice ?? 0),
      vehicleType: t.vehicleType.name,
      dropoffAddress: t.dropoffAddress,
      recipientName: d?.recipientName ?? '',
      recipientPhone: d?.recipientPhone ?? '',
      parcelDescription: d?.originalDescription ?? d?.parcelDescription ?? '',
      isFragile: d?.isFragile ?? false,
      notes: d?.notes ?? null,
      payer: d?.payer ?? 'sender',
      acceptedAt: t.acceptedAt,
      driverArrivedAt: t.driverArrivedAt,
      startedAt: t.startedAt,
      completedAt: t.completedAt,
      cancelledAt: t.cancelledAt,
      cancelReason: t.cancelReason,
      deliveryConfirmedAt: t.deliveryConfirmedAt,
      deliveryIssueReported: t.deliveryIssueReported,
    };
  }
}
