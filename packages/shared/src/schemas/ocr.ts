import { z } from 'zod';
import { tagsSchema } from './common';
import { trainSeatTypeSchema } from './trainTicket';

export const trainTicketOcrRequestSchema = z.object({
  image: z.string().trim().min(1, '图片内容不能为空'),
});

export const trainTicketOcrDraftSchema = z.object({
  trainNumber: z.string().trim().min(1).optional(),
  departureStation: z.string().trim().min(1).optional(),
  arrivalStation: z.string().trim().min(1).optional(),
  departureTime: z.string().datetime({ offset: true }).nullable().optional(),
  arrivalTime: z.string().datetime({ offset: true }).nullable().optional(),
  distance: z.number().finite().min(0, '里程不能小于 0').nullable().optional(),
  seatType: trainSeatTypeSchema.optional(),
  coachNumber: z.string().trim().min(1).nullable().optional(),
  seatNumber: z.string().trim().min(1).nullable().optional(),
  ticketPrice: z.number().int().min(0).nullable().optional(),
  orderNumber: z.string().trim().min(1).nullable().optional(),
  checkingPort: z.string().trim().min(1).nullable().optional(),
  source: z.literal('ocr').optional(),
  notes: z.string().trim().min(1).nullable().optional(),
  tags: tagsSchema.optional(),
});

export const trainTicketOcrResultSchema = z.object({
  draft: trainTicketOcrDraftSchema,
  originalResponse: z.string(),
});

export function parseTrainTicketOcrRequest(input: unknown) {
  return trainTicketOcrRequestSchema.parse(input);
}

export function parseTrainTicketOcrResult(input: unknown) {
  return trainTicketOcrResultSchema.parse(input);
}
