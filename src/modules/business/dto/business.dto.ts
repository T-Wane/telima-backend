import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const PHONE = /^\+?[0-9]{8,15}$/;

// Un champ facultatif laisse vide ("") est traite comme absent.
const emptyToNull = () =>
  Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? null : value));

// Une livraison demandee par un partenaire : le prix vient de SES tarifs, pas du formulaire.
export class CreateBusinessDeliveryDto {
  // Case H3 du quartier choisi (celle que renvoie /business/options).
  @IsString()
  @Length(15, 15, { message: 'Quartier invalide' })
  cell: string;

  @IsOptional()
  @IsUUID()
  vehicleTypeId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  recipientName: string;

  @IsString()
  @Matches(PHONE, { message: 'Numero de telephone du destinataire invalide' })
  recipientPhone: string;

  // Point de repere ou adresse precise dans le quartier (facultatif).
  @IsOptional()
  @emptyToNull()
  @IsString()
  @MaxLength(200)
  landmark?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(300)
  parcelDescription: string;

  @IsOptional()
  @IsBoolean()
  isFragile?: boolean;

  @IsOptional()
  @IsIn(['sender', 'recipient'])
  payer?: 'sender' | 'recipient';

  @IsOptional()
  @emptyToNull()
  @IsString()
  @MaxLength(300)
  notes?: string;

  // Position exacte du destinataire si elle est connue (sinon on vise le centre du quartier).
  @IsOptional()
  @IsLatitude()
  dropoffLat?: number;

  @IsOptional()
  @IsLongitude()
  dropoffLng?: number;
}

export class CancelBusinessDeliveryDto {
  @IsOptional()
  @emptyToNull()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
