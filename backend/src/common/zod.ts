import { Body, Injectable, Param, PipeTransform, Query } from '@nestjs/common';
import type { ZodTypeAny } from 'zod';

/** Validates + transforms (trim, lowercase, defaults…) with a zod schema. A ZodError becomes a 400 VALIDATION via the exception filter. */
@Injectable()
export class ZodPipe implements PipeTransform {
  constructor(private readonly schema: ZodTypeAny) {}
  transform(value: unknown) {
    return this.schema.parse(value ?? {});
  }
}
export const ZBody = (s: ZodTypeAny) => Body(new ZodPipe(s));
export const ZQuery = (s: ZodTypeAny) => Query(new ZodPipe(s));
export const ZParam = (s: ZodTypeAny) => Param(new ZodPipe(s));
