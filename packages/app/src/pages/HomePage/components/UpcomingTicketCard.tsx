import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TrainTicket, FlightTicket, Ticket } from '@tripbox/shared';
import {
  formatTrainSeatType,
  formatFlightCabinClass,
  TRAIN_CATEGORY_COLORS,
  formatTimeCN,
  formatPrice,
} from '@tripbox/shared';
import { useStationTypes, type StationType } from '../../../hooks/useStationTypes';
import { getDaysUntilCN } from '../../../utils/dateTime';
import {
  getAirlineBadgeText,
  getAirlineCode,
  getAirlineLogoSrc,
} from '../../../components/ticket/airlineDisplay';
import TodayTicketCard from './TodayTicketCard';
import './UpcomingTicketCard.css';

function getDaysUntil(dateStr: string | null): number | null {
  return getDaysUntilCN(dateStr);
}

function getStatusText(days: number | null): string | null {
  if (days === null) return null;
  if (days < 0) return '已完成';
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  return `${days}天后`;
}

function formatTime(dateStr: string | null): string {
  if (!dateStr) return '--:--';
  return formatTimeCN(dateStr);
}

function formatDuration(minutes: number | null): string {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} hr`;
  return `${h} hr ${m} min`;
}

const TAG_CLASS: Record<StationType, string> = {
  '始': 'tc-tag-start',
  '过': 'tc-tag-pass',
  '终': 'tc-tag-end',
};

/** 车次类型单字简称 */
const CATEGORY_SHORT: Record<string, string> = {
  G: '高', D: '动', C: '城', Z: '直', T: '特', K: '快', L: '临', S: '市', Y: '旅',
};

const StationTag: React.FC<{ type: StationType | null }> = ({ type }) => {
  if (!type) return null;
  return <span className={`tc-station-tag ${TAG_CLASS[type]}`}>{type}</span>;
};

const TrainUpcomingCard: React.FC<{ ticket: TrainTicket; onClick: () => void }> = ({ ticket, onClick }) => {
  const days = getDaysUntil(ticket.departureTime);
  const statusText = getStatusText(days);
  const stationTypes = useStationTypes(
    ticket.trainNumber,
    ticket.departureTime,
    ticket.departureStation,
    ticket.arrivalStation,
  );
  const price = ticket.ticketPrice == null ? '' : formatPrice(ticket.ticketPrice);

  return (
    <div className="upcoming-card" onClick={onClick}>
      <div className="tc-header">
        <span className="tc-time">{formatTime(ticket.departureTime)}</span>
        <div className="tc-mid">
          <span className="tc-train-num-row">
            <span className="tc-train-num">{ticket.trainNumber}</span>
            {CATEGORY_SHORT[ticket.trainCategory] && (
              <span
                className="tc-category-tag"
                style={{ backgroundColor: TRAIN_CATEGORY_COLORS[ticket.trainCategory] }}
              >
                {CATEGORY_SHORT[ticket.trainCategory]}
              </span>
            )}
          </span>
          <span className="tc-mid-line" />
          <span className="tc-duration">{formatDuration(ticket.durationMinutes)}</span>
        </div>
        <span className="tc-time">{formatTime(ticket.arrivalTime)}</span>
        {price ? <span className="tc-price">{price}</span> : <span />}

        <span className="tc-station">
          <StationTag type={stationTypes.dep} />
          {ticket.departureStation}
        </span>
        <span className="tc-station tc-station-arr">
          <StationTag type={stationTypes.arr} />
          {ticket.arrivalStation}
        </span>
        <span />
      </div>

      <div className="tc-details">
        <span>{formatTrainSeatType(ticket.seatType)}</span>
        {ticket.coachNumber && ticket.seatNumber && (
          <span>{ticket.coachNumber}车{ticket.seatNumber}</span>
        )}
        {ticket.trainType && <span>{ticket.trainType}</span>}
        {statusText && <span className="tc-status">{statusText}</span>}
      </div>
    </div>
  );
};

const FlightUpcomingCard: React.FC<{ ticket: FlightTicket; onClick: () => void }> = ({ ticket, onClick }) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const days = getDaysUntil(ticket.departureTime);
  const statusText = getStatusText(days);
  const price = ticket.ticketPrice == null ? '' : formatPrice(ticket.ticketPrice);
  const airlineCode = getAirlineCode(ticket.airlineIata, ticket.flightNumber);
  const airlineLogoSrc = getAirlineLogoSrc(airlineCode);

  useEffect(() => {
    setLogoFailed(false);
  }, [airlineLogoSrc]);

  return (
    <div className="upcoming-card" onClick={onClick}>
      <div className="tc-header">
        <span className="tc-time">{formatTime(ticket.departureTime)}</span>
        <div className="tc-mid">
          <span className="tc-flight-num-row">
            {airlineLogoSrc && !logoFailed ? (
              <img
                className="tc-airline-logo"
                src={airlineLogoSrc}
                alt={ticket.airline || airlineCode || '航司 logo'}
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span className="tc-airline-badge">
                {getAirlineBadgeText(ticket.airline)}
              </span>
            )}
            <span className="tc-train-num">{ticket.flightNumber}</span>
          </span>
          <span className="tc-mid-line" />
          <span className="tc-duration">{formatDuration(ticket.durationMinutes)}</span>
        </div>
        <span className="tc-time">{formatTime(ticket.arrivalTime)}</span>
        {price ? <span className="tc-price">{price}</span> : <span />}

        <span className="tc-station">
          {ticket.departureAirport}
        </span>
        <span className="tc-station tc-station-arr">
          {ticket.arrivalAirport}
        </span>
        <span />
      </div>

      <div className="tc-details">
        <span>{formatFlightCabinClass(ticket.cabinClass)}</span>
        {ticket.seatNumber && <span>{ticket.seatNumber}</span>}
        {ticket.flightType && <span>{ticket.flightType}</span>}
        {statusText && <span className="tc-status">{statusText}</span>}
      </div>
    </div>
  );
};

interface UpcomingTicketCardProps {
  ticket: Ticket;
}

const UpcomingTicketCard: React.FC<UpcomingTicketCardProps> = ({ ticket }) => {
  const [showPreview, setShowPreview] = useState(false);

  const handleClick = () => setShowPreview(true);

  return (
    <>
      {ticket.type === 'train' ? (
        <TrainUpcomingCard ticket={ticket} onClick={handleClick} />
      ) : (
        <FlightUpcomingCard ticket={ticket} onClick={handleClick} />
      )}

      {showPreview && createPortal(
        <div className="upcoming-preview-overlay" onClick={() => setShowPreview(false)}>
          <div className="upcoming-preview-content" onClick={(e) => e.stopPropagation()}>
            <TodayTicketCard ticket={ticket} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default UpcomingTicketCard;
