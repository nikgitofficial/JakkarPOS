import { Controller, Get, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import { supplierCreateSchema, supplierListQuery, supplierPatchSchema, SuppliersService } from './suppliers.service';

/** Sub-admin: the supplier list. Suppliers are deactivated, never deleted, so old deliveries keep their link. */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin/suppliers')
export class SuppliersController {
  constructor(private readonly svc: SuppliersService) {}

  @Get() list(@CurrentUser() u: Principal, @ZQuery(supplierListQuery) q: any) { return this.svc.list(u.id, q); }
  @Post() create(@CurrentUser() u: Principal, @ZBody(supplierCreateSchema) b: any) { return this.svc.create(u.id, b); }
  @Patch(':id') update(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }, @ZBody(supplierPatchSchema) b: any) { return this.svc.update(u.id, p.id, b); }
}
