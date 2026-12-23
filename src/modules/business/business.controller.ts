import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../auth/interfaces/jwt-payload.interface';
import { BusinessService, DeliveryGroup } from './business.service';
import { CancelBusinessDeliveryDto, CreateBusinessDeliveryDto } from './dto/business.dto';

const GROUP_VALUES: DeliveryGroup[] = ['active', 'completed', 'cancelled'];

// Espace Flash Business (site web des partenaires). Reserve au role "business".
@ApiTags('Business')
@ApiBearerAuth()
@Roles(UserRole.business)
@Controller('business')
export class BusinessController {
  constructor(private readonly business: BusinessService) {}

  @Get('me')
  @ApiOperation({ summary: 'Mon entreprise' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.business.me(user.id);
  }

  @Get('options')
  @ApiOperation({ summary: 'Quartiers desservis avec mes prix, types de livraison' })
  options(@CurrentUser() user: AuthenticatedUser) {
    return this.business.options(user.id);
  }

  @Get('nearby-drivers')
  @ApiOperation({ summary: 'Nombre de livreurs disponibles autour de mon entreprise' })
  nearby(@CurrentUser() user: AuthenticatedUser, @Query('vehicleTypeId') vehicleTypeId?: string) {
    return this.business.nearbyDrivers(user.id, vehicleTypeId);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Chiffres d\'une période (from inclus, to exclu) ; sans période : le mois en cours' })
  summary(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.business.summary(user.id, from, to);
  }

  @Post('deliveries')
  @ApiOperation({ summary: 'Livrer un client : demander une livraison au prix fixe de mon quartier' })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateBusinessDeliveryDto) {
    return this.business.createDelivery(user.id, dto);
  }

  @Get('deliveries')
  @ApiOperation({ summary: 'Historique de mes livraisons' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('group') group?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const g = GROUP_VALUES.find((v) => v === group);
    const p = Math.max(1, parseInt(page ?? '1', 10) || 1);
    const l = Math.min(50, Math.max(1, parseInt(limit ?? '20', 10) || 20));
    return this.business.list(user.id, g, p, l);
  }

  @Get('deliveries/:id')
  @ApiOperation({ summary: 'Suivi d une livraison (livreur et position)' })
  detail(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.business.detail(user.id, id);
  }

  @Post('deliveries/:id/retry')
  @ApiOperation({ summary: 'Relancer une livraison restee sans livreur' })
  retry(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.business.retry(user.id, id);
  }

  @Post('deliveries/:id/cancel')
  @ApiOperation({ summary: 'Annuler une livraison avant la recuperation du colis' })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBusinessDeliveryDto,
  ) {
    return this.business.cancel(user.id, id, dto);
  }

  @Post('deliveries/:id/confirm')
  @ApiOperation({ summary: 'Confirmer que le colis a bien ete recu' })
  confirm(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.business.confirm(user.id, id);
  }
}
