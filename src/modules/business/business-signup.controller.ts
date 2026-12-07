import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { BusinessService } from './business.service';
import { RegisterBusinessDto } from './dto/register.dto';

// Seule route publique de l'espace Flash Business : demander un compte.
@ApiTags('Business')
@Controller('business')
export class BusinessSignupController {
  constructor(private readonly business: BusinessService) {}

  @Public()
  @Throttle({ auth: { ttl: 3600000, limit: 5 } })
  @Post('register')
  @ApiOperation({ summary: 'Inscrire mon entreprise (en attente de validation par Flash)' })
  register(@Body() dto: RegisterBusinessDto) {
    return this.business.register(dto);
  }
}
