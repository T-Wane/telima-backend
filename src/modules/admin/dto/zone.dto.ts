import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  ValidationOptions,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_POLYGON_POINTS, MIN_POLYGON_POINTS, parsePolygon } from '../../pricing/zone-geometry';

const IsPolygon = (options?: ValidationOptions) =>
  ValidateBy(
    {
      name: 'isPolygon',
      validator: {
        validate: (value: unknown) => parsePolygon(value) !== null,
        defaultMessage: () =>
          `Le contour doit compter de ${MIN_POLYGON_POINTS} a ${MAX_POLYGON_POINTS} points [latitude, longitude]`,
      },
    },
    options,
  );

export class CreateZoneDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  name: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  city: string;

  @ApiProperty({ description: 'Latitude du centre de la zone' })
  @ValidateIf((o: CreateZoneDto) => !o.polygon)
  @IsNumber()
  centerLat: number;

  @ApiProperty({ description: 'Longitude du centre de la zone' })
  @ValidateIf((o: CreateZoneDto) => !o.polygon)
  @IsNumber()
  centerLng: number;

  @ApiProperty({ description: 'Rayon de la zone en km' })
  @ValidateIf((o: CreateZoneDto) => !o.polygon)
  @IsNumber()
  @Min(0.1)
  radiusKm: number;

  @ApiPropertyOptional({ description: 'Contour [[lat, lng], ...] ; remplace le cercle' })
  @IsOptional()
  @IsPolygon()
  polygon?: [number, number][];

  @ApiPropertyOptional({ description: 'Multiplicateur de surge (défaut 1.0)' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10, { message: 'La majoration ne peut pas depasser 10 (x2 = prix double)' })
  surgeMultiplier?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateZoneDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  centerLat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  centerLng?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  radiusKm?: number;

  @ApiPropertyOptional({ description: 'Nouveau contour [[lat, lng], ...]' })
  @IsOptional()
  @IsPolygon()
  polygon?: [number, number][];

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10, { message: 'La majoration ne peut pas depasser 10 (x2 = prix double)' })
  surgeMultiplier?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
