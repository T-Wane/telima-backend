import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermission } from '../../common/decorators/permissions.decorator';
import { AdminPartnersService } from './admin-partners.service';
import { CreatePartnerDto, SetPartnerAccessDto, SetPartnerTariffsDto, UpdatePartnerDto } from './dto/partner.dto';

// Gestion des partenaires Flash Business : approbation, suspension, position et prix fixes.
@ApiTags('Admin — Partenaires')
@ApiBearerAuth()
@Roles(UserRole.admin)
@RequirePermission('partners')
@Controller('admin/partners')
export class AdminPartnersController {
  constructor(private readonly partners: AdminPartnersService) {}

  @Get()
  @ApiOperation({ summary: 'Lister les partenaires' })
  list() {
    return this.partners.list();
  }

  @Get(':id')
  @ApiOperation({ summary: "Detail d'un partenaire avec ses prix par quartier" })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Ajouter un partenaire' })
  create(@Body() dto: CreatePartnerDto) {
    return this.partners.create(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Modifier un partenaire (infos, position, statut)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePartnerDto) {
    return this.partners.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Supprimer un partenaire et ses prix' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.remove(id);
  }

  @Put(':id/access')
  @ApiOperation({ summary: 'Creer ou renouveler l acces du partenaire a l espace Flash Business' })
  setAccess(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetPartnerAccessDto) {
    return this.partners.setAccess(id, dto);
  }

  @Delete(':id/access')
  @ApiOperation({ summary: 'Couper l acces du partenaire a l espace Flash Business' })
  revokeAccess(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.revokeAccess(id);
  }

  @Put(':id/tariffs')
  @ApiOperation({ summary: 'Remplacer les prix du partenaire (un par quartier d arrivee)' })
  setTariffs(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetPartnerTariffsDto) {
    return this.partners.setTariffs(id, dto.tariffs);
  }
}
