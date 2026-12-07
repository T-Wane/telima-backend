import { Module } from '@nestjs/common';
import { GeolocationModule } from '../geolocation/geolocation.module';
import { TripsModule } from '../trips/trips.module';
import { BusinessController } from './business.controller';
import { BusinessSignupController } from './business-signup.controller';
import { BusinessService } from './business.service';

@Module({
  imports: [TripsModule, GeolocationModule],
  controllers: [BusinessController, BusinessSignupController],
  providers: [BusinessService],
})
export class BusinessModule {}
