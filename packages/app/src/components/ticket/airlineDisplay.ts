/** 航司徽标/代码展示的共享工具 (供 TodayTicketCard / UpcomingTicketCard 等复用) */

export function getAirlineBadgeText(airline: string) {
  const text = airline.trim();
  if (!text) return '航';
  return text.slice(0, 1);
}

export function getAirlineCode(airlineIata: string | null, flightNumber: string) {
  const iata = airlineIata?.trim().toUpperCase();
  if (iata) {
    return iata;
  }

  const inferred = flightNumber.trim().toUpperCase().match(/^[A-Z0-9]{2}/)?.[0];
  return inferred ?? null;
}

export function getAirlineLogoSrc(airlineCode: string | null) {
  if (!airlineCode) return null;
  return `/airlineImg/${airlineCode}.svg`;
}
