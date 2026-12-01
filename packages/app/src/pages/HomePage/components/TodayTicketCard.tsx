import { useEffect, useMemo, useState } from 'react';
import type { TrainTicket, FlightTicket, Ticket } from '@tripbox/shared';
import { X } from 'lucide-react';
import {
  formatTrainSeatType,
  formatFlightCabinClass,
  formatPrice,
  formatTimeCN,
  formatDateCN,
  getDateKeyCN,
} from '@tripbox/shared';
import type { TrainLiveStatus } from '../../../hooks/useTrainLiveStatus';
import TrainTimetableModal from '../../../components/ticket/TrainTimetableModal';
import { extractAirportCode, resolveAirportInfo, type ResolvedAirportInfo } from '../../../services/stationService';
import { getTrainTypeImageUrl } from '../../../services/trainTypeImageService';
import {
  getAirlineBadgeText,
  getAirlineCode,
  getAirlineLogoSrc,
} from '../../../components/ticket/airlineDisplay';
import './TodayTicketCard.css';

interface TodayTicketCardProps {
  ticket: Ticket;
  liveStatus?: TrainLiveStatus;
}

function fmtTime(dateStr: string | null): string {
  if (!dateStr) return '--:--';
  return formatTimeCN(dateStr);
}

function fmtShortDate(dateStr: string | null): string {
  if (!dateStr) return '';
  return formatDateCN(dateStr);
}

function fmtDurationCompact(minutes: number | null): string {
  if (minutes == null || minutes <= 0) return '';
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;

  if (hours > 0 && mins > 0) {
    return `${hours} hr ${mins} min`;
  }

  if (hours > 0) {
    return `${hours} hr`;
  }

  return `${mins} min`;
}

const BOARDING_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  weekday: 'short',
});

function fmtBoardingDate(dateStr: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${getDateKeyCN(dateStr)},${BOARDING_WEEKDAY_FORMATTER.format(d)}`;
}

function fmtFlightAge(age: number | null): string {
  if (age == null || Number.isNaN(age)) return '--';
  const rounded = Math.round(age * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

function fmtTicketPrice(price: number | null): string {
  if (price == null || Number.isNaN(price)) return '--';
  return formatPrice(price);
}

function getAirportCode(
  iata: string | null,
  airport: string,
  city: string,
  resolvedCode?: string | null,
) {
  const normalized = resolvedCode?.trim().toUpperCase() || iata?.trim().toUpperCase();
  if (normalized) return normalized;
  return extractAirportCode(airport) ?? extractAirportCode(city) ?? '---';
}

function getAirportLabel(airport: string, city: string, resolvedAirportName?: string | null) {
  return (resolvedAirportName || airport || city || '').trim() || '--';
}

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  '正常': { label: '正常', className: 'status-normal' },
  '晚点': { label: '晚点', className: 'status-delay' },
  '检票中': { label: '检票中', className: 'status-checking' },
  '运行中': { label: '运行中', className: 'status-running' },
};

const TrainRealTicket: React.FC<{ ticket: TrainTicket; liveStatus?: TrainLiveStatus }> = ({ ticket, liveStatus }) => {
  const [showTimetable, setShowTimetable] = useState(false);
  const [showTrainTypeImage, setShowTrainTypeImage] = useState(false);
  const trainTypeImageUrl = useMemo(() => getTrainTypeImageUrl(ticket.trainType), [ticket.trainType]);

  const handleNumberClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowTimetable(true);
  };

  const handleTrainTypeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!ticket.trainType) {
      return;
    }
    setShowTrainTypeImage(true);
  };

  const statusCfg = liveStatus ? STATUS_CONFIG[liveStatus.status] : null;

  return (
    <>
      <div className="real-ticket">
        {/* Header: order number + train type */}
        <div className="real-ticket-header">
          <span className="real-ticket-order">{ticket.orderNumber || ticket.id.slice(0, 12).toUpperCase()}</span>
          <button
            type="button"
            className={`real-ticket-train-type ${ticket.trainType ? 'clickable' : 'empty'}`}
            onClick={handleTrainTypeClick}
          >
            {ticket.trainType || ''}
          </button>
        </div>

        {/* Date */}
        <div className="real-ticket-date">{fmtShortDate(ticket.departureTime)}</div>

        {/* Route: station - train number - station */}
        <div className="real-ticket-route">
          <div className="real-ticket-endpoint">
            <span className="real-ticket-station">{ticket.departureStation}</span>
            <span className="real-ticket-time">{fmtTime(ticket.departureTime)}</span>
          </div>

          <div className="real-ticket-center">
            <div className="real-ticket-number-box" onClick={handleNumberClick}>
              <span>{ticket.trainNumber}</span>
            </div>
            <div className="real-ticket-arrow">
              <div className="real-ticket-arrow-line" />
              <div className="real-ticket-arrow-head" />
            </div>
            <span className="real-ticket-dur-dist">
              {[
                ticket.durationMinutes != null ? fmtDurationCompact(ticket.durationMinutes) : '',
                ticket.distance != null ? `${ticket.distance} km` : '',
              ]
                .filter(Boolean)
                .join('/')}
            </span>
          </div>

          <div className="real-ticket-endpoint">
            <span className="real-ticket-station">{ticket.arrivalStation}</span>
            <span className="real-ticket-time">{fmtTime(ticket.arrivalTime)}</span>
          </div>
        </div>

        {/* Seat + Price */}
        <div className="real-ticket-info">
          <span className="real-ticket-seat">
            {formatTrainSeatType(ticket.seatType)}
            {ticket.coachNumber ? ` ${ticket.coachNumber}车` : ''}
            {ticket.seatNumber || ''}
          </span>
          {ticket.ticketPrice != null && (
            <span className="real-ticket-price">{formatPrice(ticket.ticketPrice)}</span>
          )}
        </div>

        {/* Checking port + Status */}
        <div className="real-ticket-status-row">
          <span className="real-ticket-checking">
            {ticket.checkingPort ? `检票口: ${ticket.checkingPort}` : ''}
          </span>
          {statusCfg && (
            <span className={`real-ticket-status ${statusCfg.className}`}>
              {statusCfg.label}
              {liveStatus!.status === '晚点' && liveStatus!.delayMinutes > 0
                ? ` ${liveStatus!.delayMinutes}分`
                : ''}
            </span>
          )}
        </div>

        {/* Progress bar (running state) - above banner */}
        {liveStatus?.status === '运行中' && (
          <div className="real-ticket-progress">
            <div className="real-ticket-progress-track">
              <div
                className="real-ticket-progress-fill"
                style={{ width: `${Math.round(liveStatus.progress * 100)}%` }}
              />
              <div
                className="real-ticket-progress-dot"
                style={{ left: `${Math.round(liveStatus.progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Bottom banner */}
        <div className="real-ticket-banner">
          享受每一段旅程
        </div>
      </div>

      <TrainTimetableModal
        isOpen={showTimetable}
        onClose={() => setShowTimetable(false)}
        trainNumber={ticket.trainNumber}
        departDate={ticket.departureTime || new Date().toISOString()}
        fromStation={ticket.departureStation}
        toStation={ticket.arrivalStation}
      />

      {showTrainTypeImage && (
        <div className="train-type-image-overlay" onClick={() => setShowTrainTypeImage(false)}>
          <div className="train-type-image-sheet" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="train-type-image-close"
              aria-label="关闭车型图片"
              onClick={() => setShowTrainTypeImage(false)}
            >
              <X size={18} />
            </button>
            {trainTypeImageUrl ? (
              <img className="train-type-image" src={trainTypeImageUrl} alt={ticket.trainType || '车型图片'} />
            ) : (
              <div className="train-type-image-empty">暂无图片</div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

const FlightRealTicket: React.FC<{ ticket: FlightTicket }> = ({ ticket }) => {
  const [resolvedDeparture, setResolvedDeparture] = useState<ResolvedAirportInfo | null>(null);
  const [resolvedArrival, setResolvedArrival] = useState<ResolvedAirportInfo | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setResolvedDeparture(null);
    setResolvedArrival(null);

    const resolveAirports = async () => {
      const [departure, arrival] = await Promise.all([
        ticket.departureAirportIata
          ? Promise.resolve<ResolvedAirportInfo | null>(null)
          : resolveAirportInfo({
            airport: ticket.departureAirport,
            city: ticket.departureCity,
            iata: ticket.departureAirportIata,
          }).catch(() => null),
        ticket.arrivalAirportIata
          ? Promise.resolve<ResolvedAirportInfo | null>(null)
          : resolveAirportInfo({
            airport: ticket.arrivalAirport,
            city: ticket.arrivalCity,
            iata: ticket.arrivalAirportIata,
          }).catch(() => null),
      ]);

      if (cancelled) {
        return;
      }

      setResolvedDeparture(departure);
      setResolvedArrival(arrival);
    };

    void resolveAirports();

    return () => {
      cancelled = true;
    };
  }, [
    ticket.arrivalAirport,
    ticket.arrivalAirportIata,
    ticket.arrivalCity,
    ticket.departureAirport,
    ticket.departureAirportIata,
    ticket.departureCity,
  ]);

  const departureCode = getAirportCode(
    ticket.departureAirportIata,
    ticket.departureAirport,
    ticket.departureCity,
    resolvedDeparture?.airport_code ?? null,
  );
  const arrivalCode = getAirportCode(
    ticket.arrivalAirportIata,
    ticket.arrivalAirport,
    ticket.arrivalCity,
    resolvedArrival?.airport_code ?? null,
  );
  const departureLabel = getAirportLabel(
    ticket.departureAirport,
    ticket.departureCity,
    resolvedDeparture?.airport_name ?? null,
  );
  const arrivalLabel = getAirportLabel(
    ticket.arrivalAirport,
    ticket.arrivalCity,
    resolvedArrival?.airport_name ?? null,
  );
  const distanceText = ticket.distance != null ? `${Math.round(ticket.distance)} KM` : '--';
  const aircraftText = ticket.flightType?.trim() || '--';
  const tailText = ticket.tailNumber?.trim() || '--';
  const priceText = fmtTicketPrice(ticket.ticketPrice);
  const ageText = fmtFlightAge(ticket.flightAge);
  const bookingReference = ticket.bookingReference?.trim() || ticket.id.slice(0, 14).toUpperCase();
  const airlineCode = getAirlineCode(ticket.airlineIata, ticket.flightNumber);
  const airlineLogoSrc = getAirlineLogoSrc(airlineCode);

  useEffect(() => {
    setLogoFailed(false);
  }, [airlineLogoSrc]);

  return (
    <div className="real-ticket flight-real-ticket flight-boarding-ticket">
      <div className="flight-ticket-shell">
        <div className="flight-ticket-header-row">
          <div className="flight-airline-block">
            {airlineLogoSrc && !logoFailed ? (
              <img
                className="flight-airline-logo"
                src={airlineLogoSrc}
                alt={ticket.airline || airlineCode || '航司 logo'}
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span className="flight-airline-badge">{getAirlineBadgeText(ticket.airline)}</span>
            )}
            <div className="flight-airline-texts">
              <span className="flight-airline-name">{ticket.airline || '未命名航司'}</span>
            </div>
          </div>
          <div className="flight-ticket-number-block">
            <span className="flight-ticket-number-label">Flight NO.</span>
            <span className="flight-ticket-number-value">{ticket.flightNumber}</span>
          </div>
        </div>

        <div className="flight-route-row">
          <div className="flight-airport-block align-left">
            <div className="flight-airport-code">{departureCode}</div>
          </div>

          <div className="flight-route-track">
            <span className="flight-route-dot" />
            <span className="flight-route-line" />
            <span className="flight-route-plane">✈</span>
            <span className="flight-route-line" />
            <span className="flight-route-dot" />
          </div>

          <div className="flight-airport-block align-right">
            <div className="flight-airport-code">{arrivalCode}</div>
          </div>

          <div className="flight-airport-name-wrap align-left">
            <div className="flight-airport-name">{departureLabel}</div>
          </div>

          <div className="flight-airport-name-spacer" />

          <div className="flight-airport-name-wrap align-right">
            <div className="flight-airport-name">{arrivalLabel}</div>
          </div>
        </div>

        <div className="flight-ticket-metrics">
          <div className="flight-metric-row flight-metric-row-main">
            <div className="flight-metric-card no-wrap">
              <span className="flight-metric-label">Date</span>
              <span className="flight-metric-value">{fmtBoardingDate(ticket.departureTime)}</span>
            </div>
            <div className="flight-metric-spacer" aria-hidden="true" />
            <div className="flight-metric-card no-wrap">
              <span className="flight-metric-label">Price</span>
              <span className="flight-metric-value">{priceText}</span>
            </div>
          </div>

          <div className="flight-metric-row">
            <div className="flight-metric-card">
              <span className="flight-metric-label">CLASS</span>
              <span className="flight-metric-value">{formatFlightCabinClass(ticket.cabinClass)}</span>
            </div>
            <div className="flight-metric-card align-center">
              <span className="flight-metric-label">SEAT</span>
              <span className="flight-metric-value">{ticket.seatNumber?.trim() || '--'}</span>
            </div>
            <div className="flight-metric-card">
              <span className="flight-metric-label">Range</span>
              <span className="flight-metric-value">{distanceText}</span>
            </div>
          </div>

          <div className="flight-metric-row">
            <div className="flight-metric-card">
              <span className="flight-metric-label">Flight Type</span>
              <span className="flight-metric-value">{aircraftText}</span>
            </div>
            <div className="flight-metric-card align-center">
              <span className="flight-metric-label">Age</span>
              <span className="flight-metric-value">{ageText}</span>
            </div>
            <div className="flight-metric-card">
              <span className="flight-metric-label">Tail No.</span>
              <span className="flight-metric-value">{tailText}</span>
            </div>
          </div>
        </div>

        <div className="flight-time-row">
          <span className="flight-time-value">{fmtTime(ticket.departureTime)}</span>
          <div className="flight-time-track-wrap">
            <div className="flight-route-track time-track">
              <span className="flight-route-dot" />
              <span className="flight-route-line" />
              <span className="flight-route-plane dark">✈</span>
              <span className="flight-route-line" />
              <span className="flight-route-dot" />
            </div>
            <span className="flight-duration-text">{fmtDurationCompact(ticket.durationMinutes) || '--'}</span>
          </div>
          <span className="flight-time-value">{fmtTime(ticket.arrivalTime)}</span>
        </div>

        <div className="flight-ticket-footer-code">{bookingReference}</div>
      </div>
    </div>
  );
};

const TodayTicketCard: React.FC<TodayTicketCardProps> = ({ ticket, liveStatus }) => {
  if (ticket.type === 'train') return <TrainRealTicket ticket={ticket} liveStatus={liveStatus} />;
  return <FlightRealTicket ticket={ticket} />;
};

export default TodayTicketCard;
