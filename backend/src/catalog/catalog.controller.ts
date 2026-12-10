import { Controller, Delete, Get, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import * as C from './catalog.service';

type Id = { id: string };

@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin')
export class CatalogController {
  constructor(private readonly svc: C.CatalogService) {}

  @Get('items') items(@CurrentUser() u: Principal, @ZQuery(C.itemListQuery) q: any) { return this.svc.listItems(u.id, q); }
  @Post('items') create(@CurrentUser() u: Principal, @ZBody(C.itemBody) b: any) { return this.svc.createItem(u.id, b); }
  @Post('items/bulk') bulk(@CurrentUser() u: Principal, @ZBody(C.itemBulk) b: any) { return this.svc.bulkItems(u.id, b.items); }
  @Patch('items/:id') patch(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(C.itemPatch) b: any) { return this.svc.patchItem(u.id, p.id, b); }
  @Delete('items/:id') remove(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.deactivateItem(u.id, p.id); }

  @Get('price-lists') lists(@CurrentUser() u: Principal) { return this.svc.listPriceLists(u.id); }
  @Post('price-lists') createList(@CurrentUser() u: Principal, @ZBody(C.priceListCreate) b: any) { return this.svc.createPriceList(u.id, b.name); }
  @Get('price-lists/:id') getList(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.getPriceList(u.id, p.id); }
  @Put('price-lists/:id') saveList(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(C.priceListPut) b: any) { return this.svc.savePriceList(u.id, p.id, b); }
  @Delete('price-lists/:id') deleteList(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.deletePriceList(u.id, p.id); }
}
