import { Controller, ForbiddenException, Get, Post, Patch, Body, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { TripStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermission } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/interfaces/jwt-payload.interface';
import { hasFullAccess } from '../../common/permissions';
import { IsString, IsEnum, IsOptional, IsBoolean, MinLength } from 'class-validator';

class CreateUserDto {
  @IsString()
  @MinLength(2)
  firstName: string;

  @IsString()
  @MinLength(2)
  lastName: string;

  @IsString()
  phone: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsEnum(UserRole)
  role: UserRole;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsString()
  @MinLength(6)
  @IsOptional()
  password?: string;
}

class UpdateUserDto {
  @IsString()
  @IsOptional()
  firstName?: string;

  @IsString()
  @IsOptional()
  lastName?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsString()
  @MinLength(6)
  @IsOptional()
  password?: string;
}

// Retire les secrets avant d'envoyer un utilisateur au dashboard.
function withoutSecrets<T extends { passwordHash?: string | null }>(user: T): Omit<T, 'passwordHash'> {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

// Endpoints admin de consultation des utilisateurs et des courses (Sprint 6).
@ApiTags('Admin — Users & Trips')
@ApiBearerAuth()
@Roles(UserRole.admin)
@Controller('admin')
export class AdminUsersTripsController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermission('clients', 'drivers')
  @Get('users')
  @ApiOperation({ summary: 'Lister les utilisateurs (filtre role, recherche, pagination)' })
  @ApiQuery({ name: 'role', required: false, enum: UserRole })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async listUsers(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('role') role?: UserRole,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const p = page ? parseInt(page, 10) : 1;
    const l = limit ? parseInt(limit, 10) : 20;
    const skip = (p - 1) * l;

    // Sans acces total, les comptes du dashboard (employes) restent invisibles.
    const full = hasFullAccess(actor.permissions);
    if (!full && role === UserRole.admin) {
      throw new ForbiddenException('Acces refuse : droits insuffisants');
    }
    const where = {
      ...(role && { role }),
      ...(!full && !role && { role: { in: [UserRole.client, UserRole.driver] } }),
      ...(search && {
        OR: [
          { firstName: { contains: search, mode: 'insensitive' as const } },
          { lastName: { contains: search, mode: 'insensitive' as const } },
          { phone: { contains: search } },
          { email: { contains: search, mode: 'insensitive' as const } },
        ],
      }),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: l,
        orderBy: { createdAt: 'desc' },
        include: {
          driver: {
            select: {
              id: true,
              status: true,
              isOnline: true,
              rating: true,
              commissionDue: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users.map(withoutSecrets),
      meta: { total, page: p, limit: l, totalPages: Math.ceil(total / l) },
    };
  }

  @RequirePermission('courses', 'clients', 'dashboard')
  @Get('trips')
  @ApiOperation({ summary: 'Lister les courses (filtres statut/service, pagination)' })
  @ApiQuery({ name: 'status', required: false, enum: TripStatus })
  @ApiQuery({ name: 'serviceType', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async listTrips(
    @Query('status') status?: TripStatus,
    @Query('serviceType') serviceType?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const p = page ? parseInt(page, 10) : 1;
    const l = limit ? parseInt(limit, 10) : 20;
    const skip = (p - 1) * l;

    const where = {
      ...(status && { status }),
      ...(serviceType && { serviceType: serviceType as never }),
    };

    const [trips, total] = await Promise.all([
      this.prisma.trip.findMany({
        where,
        skip,
        take: l,
        orderBy: { createdAt: 'desc' },
        include: {
          client: { select: { firstName: true, lastName: true, phone: true } },
          driver: {
            include: { user: { select: { firstName: true, lastName: true, phone: true } } },
          },
          vehicleType: { select: { name: true } },
        },
      }),
      this.prisma.trip.count({ where }),
    ]);

    return {
      data: trips.map((t) => ({
        id: t.id,
        status: t.status,
        serviceType: t.serviceType,
        pickupAddress: t.pickupAddress,
        dropoffAddress: t.dropoffAddress,
        estimatedPrice: Number(t.estimatedPrice ?? 0),
        finalPrice: t.finalPrice != null ? Number(t.finalPrice) : null,
        commissionAmount: t.commissionAmount != null ? Number(t.commissionAmount) : null,
        client: [t.client.firstName, t.client.lastName].filter(Boolean).join(' ') || t.client.phone,
        driver: t.driver
          ? [t.driver.user.firstName, t.driver.user.lastName].filter(Boolean).join(' ') ||
            t.driver.user.phone
          : null,
        vehicleType: t.vehicleType.name,
        createdAt: t.createdAt,
        completedAt: t.completedAt,
      })),
      meta: { total, page: p, limit: l, totalPages: Math.ceil(total / l) },
    };
  }

  @RequirePermission('clients', 'drivers')
  @Get('users/:id')
  @ApiOperation({ summary: "Détail d'un utilisateur (admin)" })
  async getUser(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        driver: {
          select: {
            id: true,
            status: true,
            isOnline: true,
            rating: true,
            commissionDue: true,
            balance: true,
            vehicle: { include: { vehicleType: true } },
          },
        },
      },
    });
    if (!user) return null;
    if (user.role === UserRole.admin && !hasFullAccess(actor.permissions)) {
      throw new ForbiddenException('Acces refuse : droits insuffisants');
    }

    const trips = await this.prisma.trip.findMany({
      where: { clientId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: {
        driver: { include: { user: { select: { firstName: true, lastName: true } } } },
        vehicleType: { select: { name: true } },
      },
    });

    const stats = await this.prisma.trip.aggregate({
      where: { clientId: id, status: 'completed' },
      _sum: { finalPrice: true },
      _count: true,
    });

    return {
      ...withoutSecrets(user),
      trips: trips.map((t) => ({
        id: t.id,
        status: t.status,
        serviceType: t.serviceType,
        finalPrice: t.finalPrice != null ? Number(t.finalPrice) : null,
        createdAt: t.createdAt,
        driver: t.driver
          ? [t.driver.user.firstName, t.driver.user.lastName].filter(Boolean).join(' ')
          : null,
        vehicleType: t.vehicleType.name,
      })),
      stats: {
        totalTrips: stats._count,
        totalSpent: Number(stats._sum.finalPrice ?? 0),
      },
    };
  }

  @RequirePermission('finances')
  @Get('payments')
  @ApiOperation({ summary: 'Lister les paiements de commission (admin, pagination)' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'status', required: false, description: 'Filtrer par statut (pending/succeeded/failed/expired)' })
  @ApiQuery({ name: 'driverId', required: false, description: 'Filtrer par chauffeur' })
  async listPayments(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('driverId') driverId?: string,
  ) {
    const p = page ? parseInt(page, 10) : 1;
    const l = limit ? parseInt(limit, 10) : 20;
    const skip = (p - 1) * l;

    const where: any = {};
    if (status && ['pending', 'succeeded', 'failed', 'expired'].includes(status)) {
      where.status = status;
    }
    if (driverId) {
      where.driverId = driverId;
    }

    const [payments, total] = await Promise.all([
      this.prisma.commissionPayment.findMany({
        where,
        skip,
        take: l,
        orderBy: { createdAt: 'desc' },
        include: {
          driver: {
            include: { user: { select: { firstName: true, lastName: true, phone: true } } },
          },
        },
      }),
      this.prisma.commissionPayment.count({ where }),
    ]);

    return {
      data: payments.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        status: p.status,
        method: 'Orange Money',
        reference: p.transactionRef,
        orderId: p.orderId,
        paymentUrl: p.paymentUrl,
        txnid: p.txnid,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
        driverId: p.driverId,
        driver:
          [p.driver.user.firstName, p.driver.user.lastName].filter(Boolean).join(' ') ||
          p.driver.user.phone,
        driverPhone: p.driver.user.phone,
      })),
      meta: { total, page: p, limit: l, totalPages: Math.ceil(total / l) },
    };
  }

  @RequirePermission('finances')
  @Get('payments/:id')
  @ApiOperation({ summary: 'Détail d\'un paiement de commission (admin)' })
  async getPayment(@Param('id', ParseUUIDPipe) id: string) {
    const payment = await this.prisma.commissionPayment.findUnique({
      where: { id },
      include: {
        driver: {
          include: { user: { select: { firstName: true, lastName: true, phone: true } } },
        },
      },
    });
    if (!payment) return null;
    return {
      id: payment.id,
      amount: Number(payment.amount),
      status: payment.status,
      method: 'Orange Money',
      transactionRef: payment.transactionRef,
      orderId: payment.orderId,
      notifToken: payment.notifToken,
      paymentUrl: payment.paymentUrl,
      txnid: payment.txnid,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      driverId: payment.driverId,
      driver:
        [payment.driver.user.firstName, payment.driver.user.lastName].filter(Boolean).join(' ') ||
        payment.driver.user.phone,
      driverPhone: payment.driver.user.phone,
    };
  }

  @RequirePermission('finances', 'drivers')
  @Get('drivers/:id/payments')
  @ApiOperation({ summary: 'Historique des paiements de commission d\'un chauffeur (admin)' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async listDriverPayments(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const p = page ? parseInt(page, 10) : 1;
    const l = limit ? parseInt(limit, 10) : 20;
    const skip = (p - 1) * l;

    const [payments, total] = await Promise.all([
      this.prisma.commissionPayment.findMany({
        where: { driverId: id },
        skip,
        take: l,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.commissionPayment.count({ where: { driverId: id } }),
    ]);

    return {
      data: payments.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        status: p.status,
        orderId: p.orderId,
        transactionRef: p.transactionRef,
        txnid: p.txnid,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
      meta: { total, page: p, limit: l, totalPages: Math.ceil(total / l) },
    };
  }

  @RequirePermission('courses', 'clients', 'dashboard')
  @Get('trips/:id')
  @ApiOperation({ summary: "Détail d'une course (admin)" })
  async getTrip(@Param('id', ParseUUIDPipe) id: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id },
      include: {
        client: { select: { firstName: true, lastName: true, phone: true, partnerAccount: { select: { phone: true } } } },
        driver: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } },
        vehicleType: true,
        rideDetails: true,
        deliveryDetails: true,
        stops: true,
        ratings: true,
      },
    });
    if (!trip) return null;
    // Livraison d'un partenaire : on affiche le numero de l'entreprise, pas le numero interne du compte.
    const { partnerAccount, ...client } = trip.client;
    return { ...trip, client: { ...client, phone: partnerAccount?.phone ?? client.phone } };
  }

  @Post('users')
  @ApiOperation({ summary: 'Créer un utilisateur (admin)' })
  async createUser(@Body() dto: CreateUserDto) {
    const data: any = {
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
      email: dto.email || null,
      role: dto.role,
      isActive: dto.isActive ?? true,
    };

    if (dto.password) {
      data.passwordHash = await bcrypt.hash(dto.password, 10);
    }

    const user = await this.prisma.user.create({ data });

    if (dto.role === UserRole.driver) {
      await this.prisma.driver.create({
        data: { userId: user.id },
      });
    }

    return withoutSecrets(user);
  }

  @Patch('users/:id')
  @ApiOperation({ summary: 'Modifier un utilisateur (admin)' })
  async updateUser(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    const data: any = {
      ...(dto.firstName !== undefined && { firstName: dto.firstName }),
      ...(dto.lastName !== undefined && { lastName: dto.lastName }),
      ...(dto.phone !== undefined && { phone: dto.phone }),
      ...(dto.email !== undefined && { email: dto.email }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
    };

    if (dto.password) {
      data.passwordHash = await bcrypt.hash(dto.password, 10);
    }

    return withoutSecrets(await this.prisma.user.update({ where: { id }, data }));
  }
}
