import type { FlightCabinClass, TrainSeatType } from './ticket';

export interface TrainTicketOcrDraft {
  trainNumber?: string;
  departureStation?: string;
  arrivalStation?: string;
  departureTime?: string | null;
  arrivalTime?: string | null;
  distance?: number | null;
  seatType?: TrainSeatType;
  coachNumber?: string | null;
  seatNumber?: string | null;
  ticketPrice?: number | null;
  orderNumber?: string | null;
  checkingPort?: string | null;
  source?: 'ocr';
  notes?: string | null;
  tags?: string[];
}

export interface TrainTicketOcrResult {
  draft: TrainTicketOcrDraft;
  originalResponse: string;
}

export interface FlightTicketOcrDraft {
  flightNumber?: string;
  airline?: string;
  departureAirport?: string;
  arrivalAirport?: string;
  departureCity?: string;
  arrivalCity?: string;
  departureTime?: string;
  arrivalTime?: string;
  distance?: number | null;
  cabinClass?: FlightCabinClass;
  seatNumber?: string | null;
  flightType?: string | null;
  tailNumber?: string | null;
  flightAge?: number | null;
  departureTerminal?: string | null;
  arrivalTerminal?: string | null;
  ticketPrice?: number | null;
  bookingReference?: string | null;
  source?: 'ocr';
  notes?: string | null;
  tags?: string[];
}

export interface FlightTicketOcrResult {
  draft: FlightTicketOcrDraft;
  originalResponse: string;
}

export type AutoTicketOcrResult =
  | { ticketType: 'train'; draft: TrainTicketOcrDraft; originalResponse: string }
  | { ticketType: 'flight'; draft: FlightTicketOcrDraft; originalResponse: string };
