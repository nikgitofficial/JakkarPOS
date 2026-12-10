import { Global, Module } from '@nestjs/common';
import { TaxProfileController } from './tax.controller';
import { TaxProfileService } from './tax-profile.service';

@Global()
@Module({ controllers: [TaxProfileController], providers: [TaxProfileService], exports: [TaxProfileService] })
export class TaxModule {}
