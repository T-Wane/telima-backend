import { Transform } from 'class-transformer';
import { IsEmail, IsLatitude, IsLongitude, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

// Inscription d'une entreprise depuis le site Flash Business. Elle reste "en attente"
// jusqu'a la validation par Flash : aucun champ ne permet de choisir son statut ou ses prix.
export class RegisterBusinessDto {
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  managerName: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s.-]/g, '') : value))
  @IsString()
  @Matches(/^\+?[0-9]{8,15}$/, { message: 'Numero de telephone invalide' })
  phone: string;

  @trim()
  @IsEmail({}, { message: 'Adresse email invalide' })
  @MaxLength(150)
  email: string;

  @IsString()
  @MinLength(8, { message: 'Le mot de passe doit avoir au moins 8 caracteres' })
  @MaxLength(72)
  password: string;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(60)
  activityType?: string;

  @trim()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  address: string;

  @IsLatitude()
  lat: number;

  @IsLongitude()
  lng: number;
}
