import { z } from 'zod';

export const ticketSourceValues = ['manual', 'ocr', '12306_sync', 'import'] as const;
export const ticketSourceSchema = z.enum(ticketSourceValues);

export const isoDateTimeSchema = z.string().datetime({ offset: true });
export const nullableIsoDateTimeSchema = isoDateTimeSchema.nullable();
export const nonEmptyStringSchema = z.string().trim().min(1, '该字段不能为空');
export const nullableNonEmptyStringSchema = nonEmptyStringSchema.nullable();
export const nullableFiniteNumberSchema = z.number().finite().nullable();
export const tagsSchema = z.array(nonEmptyStringSchema);

export const syncMetaSchema = z.object({
  id: nonEmptyStringSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  deletedAt: nullableIsoDateTimeSchema,
  syncVersion: z.number().int().min(0),
  deviceId: nonEmptyStringSchema,
});
