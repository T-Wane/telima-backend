import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermission } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/interfaces/jwt-payload.interface';

// Alertes d'urgence (SOS) : liste des alertes non traitees + marquage "traitee".
@ApiTags('Admin — Alertes SOS')
@ApiBearerAuth()
@Roles(UserRole.admin)
@RequirePermission('dashboard', 'courses')
@Controller('admin/sos-alerts')
export class AdminSosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('open')
  @ApiOperation({ summary: 'Alertes SOS non traitees (les plus recentes en premier)' })
  async listOpen() {
    const rows = await this.prisma.sosAlert.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => {
      const d = (r.details ?? {}) as Record<string, unknown>;
      return {
        id: r.id,
        tripId: r.tripId,
        raisedBy: r.raisedBy,
        raisedAt: r.createdAt.toISOString(),
        lat: r.lat,
        lng: r.lng,
        message: r.message,
        ...d,
      };
    });
  }

  @Patch(':id/resolve')
  @ApiOperation({ summary: 'Marquer une alerte SOS comme traitee' })
  async resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const alert = await this.prisma.sosAlert.findUnique({ where: { id } });
    if (!alert) throw new NotFoundException('Alerte introuvable');
    if (!alert.resolvedAt) {
      await this.prisma.sosAlert.update({
        where: { id },
        data: { resolvedAt: new Date(), resolvedById: user.id },
      });
    }
    return { resolved: true };
  }
}
