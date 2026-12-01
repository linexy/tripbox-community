import { z } from 'zod';
import {
  isoDateTimeSchema,
  nonEmptyStringSchema,
  nullableNonEmptyStringSchema,
  syncMetaSchema,
  tagsSchema,
  ticketSourceSchema,
} from './common';

export const flightCabinClassSchema = nonEmptyStringSchema;

function withFlightTimingValidation<T extends z.ZodTypeAny>(schema: T) {
  return schema.superRefine((value: {
    departureTime?: string;
    arrivalTime?: string;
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

const flightTicketObjectSchema = syncMetaSchema.extend({
  type: z.literal('flight'),
  flightNumber: nonEmptyStringSchema,
  airline: nonEmptyStringSchema,
  airlineIata: nullableNonEmptyStringSchema,
  departureAirport: nonEmptyStringSchema,
  arrivalAirport: nonEmptyStringSchema,
  departureAirportIata: nullableNonEmptyStringSchema,
  arrivalAirportIata: nullableNonEmptyStringSchema,
  departureCity: nonEmptyStringSchema,
  arrivalCity: nonEmptyStringSchema,
  departureTime: isoDateTimeSchema,
  arrivalTime: isoDateTimeSchema,
  durationMinutes: z.number().int().min(0, '飞行时长不能小于 0'),
  distance: z.number().finite().min(0, '航距不能小于 0').nullable(),
  cabinClass: flightCabinClassSchema,
  seatNumber: nullableNonEmptyStringSchema,
  flightType: nullableNonEmptyStringSchema,
  tailNumber: nullableNonEmptyStringSchema,
  flightAge: z.number().finite().min(0, '机龄不能小于 0').nullable(),
  departureTerminal: nullableNonEmptyStringSchema,
  arrivalTerminal: nullableNonEmptyStringSchema,
  ticketPrice: z.number().int().min(0, '票价不能小于 0').nullable(),
  bookingReference: nullableNonEmptyStringSchema,
  source: ticketSourceSchema,
  notes: nullableNonEmptyStringSchema,
  tags: tagsSchema,
});

const flightTicketInputObjectSchema = flightTicketObjectSchema.omit({
  id: true,
  type: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  syncVersion: true,
  deviceId: true,
});

export const flightTicketSchema = withFlightTimingValidation(flightTicketObjectSchema);
export const flightTicketInputSchema = withFlightTimingValidation(flightTicketInputObjectSchema);
export const flightTicketUpdateSchema = withFlightTimingValidation(flightTicketInputObjectSchema.partial());

export function parseFlightTicket(input: unknown) {
  return flightTicketSchema.parse(input);
}

export function parseFlightTicketInput(input: unknown) {
  return flightTicketInputSchema.parse(input);
}

export function parseFlightTicketUpdate(input: unknown) {
  return flightTicketUpdateSchema.parse(input);
}

export function isFlightTicket(input: unknown): input is z.infer<typeof flightTicketSchema> {
  return flightTicketSchema.safeParse(input).success;
}
