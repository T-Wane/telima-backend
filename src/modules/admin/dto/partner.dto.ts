import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PartnerStatus } from '@prisma/client';

const PHONE = /^\+?[0-9]{8,15}$/;

// Un champ facultatif laisse vide ("") est traite comme absent.
const emptyToNull = () =>
  Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? null : value));

export class CreatePartnerDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsString()
  @MinLength(2)
  managerName: string;

  @IsString()
  @Matches(PHONE, { message: 'Numero de telephone invalide' })
  phone: string;

  @IsOptional()
  @emptyToNull()
  @IsEmail()
  email?: string;

  @IsOptional()
  @emptyToNull()
  @IsString()
  activityType?: string;

  @IsString()
  @MinLength(3)
  address: string;

  @IsLatitude()
  lat: number;

  @IsLongitude()
  lng: number;

  @IsOptional()
  @IsEnum(PartnerStatus)
  status?: PartnerStatus;

  @IsOptional()
  @emptyToNull()
  @IsString()
  notes?: string;
}

export class UpdatePartnerDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  managerName?: string;

  @IsOptional()
  @IsString()
  @Matches(PHONE, { message: 'Numero de telephone invalide' })
  phone?: string;

  @IsOptional()
  @emptyToNull()
  @IsEmail()
  email?: string;

  @IsOptional()
  @emptyToNull()
  @IsString()
  activityType?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  address?: string;

  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  @IsOptional()
  @IsEnum(PartnerStatus)
  status?: PartnerStatus;

  @IsOptional()
  @emptyToNull()
  @IsString()
  notes?: string;
}

// Acces de connexion du partenaire a l'espace Flash Business. Sans mot de passe fourni, il est genere.
export class SetPartnerAccessDto {
  @IsEmail()
  email: string;

  @IsOptional()
  @emptyToNull()
  @IsString()
  @MinLength(8)
  password?: string;
}

// Un prix vers une case H3 ; "label" est le nom du quartier de la case.
export class TariffItemDto {
  @IsString()
  @Length(15, 15, { message: 'Case invalide' })
  cell: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  price: number;
}

// Remplace d'un coup tous les prix du partenaire (un prix par case d'arrivee).
export class SetPartnerTariffsDto {
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => TariffItemDto)
  tariffs: TariffItemDto[];
}
