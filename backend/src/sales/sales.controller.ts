import { Controller, HttpCode, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../common/decorators';
import { type Principal } from '../common/types';
import { ZBody } from '../common/zod';
import { checkoutSchema, SalesService, type CheckoutInput } from './sales.service';

@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile/sales')
export class MobileSalesController {
  constructor(private readonly sales: SalesService) {}

  /** Idempotent: re-sending the same clientId returns the original invoice with 200 + replayed:true. */
  @HttpCode(201) @Post()
  async checkout(@CurrentUser() u: Principal, @ZBody(checkoutSchema) b: CheckoutInput, @Res({ passthrough: true }) res: Response) {
    const out = await this.sales.checkout({ id: u.id, ownerId: u.ownerId }, b);
    if (out.replayed) res.status(200);
    return out;
  }
}
