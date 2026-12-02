import { Module } from '@nestjs/common';
import { GeolocationModule } from '../geolocation/geolocation.module';
import { TripsModule } from '../trips/trips.module';
import { BusinessController } from './business.controller';
import { BusinessService } from './business.service';

@Module({
  imports: [TripsModule, GeolocationModule],
  controllers: [BusinessController],
  providers: [BusinessService],
})
export class BusinessModule {}
