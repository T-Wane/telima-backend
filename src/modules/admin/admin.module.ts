import { Module } from '@nestjs/common';
import { AdminPricingController } from './admin-pricing.controller';
import { AdminStatsController } from './admin-stats.controller';
import { AdminUsersTripsController } from './admin-users-trips.controller';
import { AdminSettingsController } from './admin-settings.controller';
import { AdminStaffController } from './admin-staff.controller';
import { AdminStaffService } from './admin-staff.service';
import { AdminPartnersController } from './admin-partners.controller';
import { AdminPartnersService } from './admin-partners.service';
import { AdminSosController } from './admin-sos.controller';
import { PricingModule } from '../pricing/pricing.module';

@Module({
  imports: [PricingModule],
  controllers: [
    AdminPricingController,
    AdminStatsController,
    AdminUsersTripsController,
    AdminSettingsController,
    AdminStaffController,
    AdminPartnersController,
    AdminSosController,
  ],
  providers: [AdminStaffService, AdminPartnersService],
})
export class AdminModule {}
