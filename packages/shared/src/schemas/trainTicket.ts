import { z } from 'zod';
import {
  nullableIsoDateTimeSchema,
  nullableNonEmptyStringSchema,
  nonEmptyStringSchema,
  syncMetaSchema,
  tagsSchema,
  ticketSourceSchema,
} from './common';

export const trainCategoryValues = [
  'G',
  'D',
  'C',
  'Z',
  'T',
  'K',
  'L',
  'S',
  'Y',
  'other',
] as const;

export const trainCategorySchema = z.enum(trainCategoryValues);
export const trainSeatTypeSchema = nonEmptyStringSchema;

function withTrainTimingValidation<T extends z.ZodTypeAny>(schema: T) {
  return schema.superRefine((value: {
    departureTime?: string | null;
    arrivalTime?: string | null;
  }, ctx) => {
    if (!value.departureTime || !value.arrivalTime) return;

    if (new Date(value.arrivalTime).getTime() < new Date(value.departureTime).getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['arrivalTime'],
        message: '到达时间不能早于出发时间',
      });
    }
  });
}

const trainTicketObjectSchema = syncMetaSchema.extend({
  type: z.literal('train'),
  trainNumber: nonEmptyStringSchema,
  trainCategory: trainCategorySchema,
  trainType: nullableNonEmptyStringSchema,
  departureStation: nonEmptyStringSchema,
  arrivalStation: nonEmptyStringSchema,
  departureStationCode: nullableNonEmptyStringSchema,
  arrivalStationCode: nullableNonEmptyStringSchema,
  departureTime: nullableIsoDateTimeSchema,
  arrivalTime: nullableIsoDateTimeSchema,
  durationMinutes: z.number().int().min(0, '运行时长不能小于 0').nullable(),
  distance: z.number().finite().min(0, '里程不能小于 0').nullable(),
  seatType: trainSeatTypeSchema,
  coachNumber: nullableNonEmptyStringSchema,
  seatNumber: nullableNonEmptyStringSchema,
  ticketPrice: z.number().int().min(0, '票价不能小于 0').nullable(),
  orderNumber: nullableNonEmptyStringSchema,
  checkingPort: nullableNonEmptyStringSchema,
  source: ticketSourceSchema,
  notes: nullableNonEmptyStringSchema,
  tags: tagsSchema,
});

const trainTicketInputObjectSchema = trainTicketObjectSchema.omit({
  id: true,
  type: true,
  trainCategory: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  syncVersion: true,
  deviceId: true,
});

export const trainTicketSchema = withTrainTimingValidation(trainTicketObjectSchema);
export const trainTicketInputSchema = withTrainTimingValidation(trainTicketInputObjectSchema);
export const trainTicketUpdateSchema = withTrainTimingValidation(trainTicketInputObjectSchema.partial());

export function parseTrainTicket(input: unknown) {
  return trainTicketSchema.parse(input);
}

export function parseTrainTicketInput(input: unknown) {
  return trainTicketInputSchema.parse(input);
}

export function parseTrainTicketUpdate(input: unknown) {
  return trainTicketUpdateSchema.parse(input);
}

export function isTrainTicket(input: unknown): input is z.infer<typeof trainTicketSchema> {
  return trainTicketSchema.safeParse(input).success;
}
