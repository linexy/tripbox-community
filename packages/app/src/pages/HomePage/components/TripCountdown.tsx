import { useState, useEffect } from 'react';
import type { Ticket } from '@tripbox/shared';
import {
  TRAIN_CATEGORY_LABELS,
  TRAIN_CATEGORY_COLORS,
  formatDateCN,
  formatTimeCN,
} from '@tripbox/shared';
import './HomeComponents.css';

interface TripCountdownProps {
  ticket: Ticket;
}

function calcRemaining(departureTime: string) {
  const diff = new Date(departureTime).getTime() - Date.now();
  // 无效时间 (NaN) 按已过期处理,避免渲染 NaN 倒计时
  if (Number.isNaN(diff) || diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  return { days, hours, minutes, seconds, expired: false };
}

function getRouteLabel(ticket: Ticket): string {
  if (ticket.type === 'train') return `${ticket.departureStation} → ${ticket.arrivalStation}`;
  return `${ticket.departureCity || ticket.departureAirport} → ${ticket.arrivalCity || ticket.arrivalAirport}`;
}

function getNumberLabel(ticket: Ticket): string {
  if (ticket.type === 'train') return ticket.trainNumber;
  return `${ticket.airline} ${ticket.flightNumber}`;
}

const TripCountdown: React.FC<TripCountdownProps> = ({ ticket }) => {
  const depTime = ticket.departureTime ?? '';
  const [remaining, setRemaining] = useState(() => calcRemaining(depTime));

  useEffect(() => {
    setRemaining(calcRemaining(depTime));
    const timer = setInterval(() => setRemaining(calcRemaining(depTime)), 1000);
    return () => clearInterval(timer);
  }, [depTime]);

  if (remaining.expired) return null;

  const badgeColor = ticket.type === 'train'
    ? TRAIN_CATEGORY_COLORS[ticket.trainCategory]
    : '#6a1b9a';
  const badgeLabel = ticket.type === 'train'
    ? TRAIN_CATEGORY_LABELS[ticket.trainCategory]
    : '飞机';

  return (
    <div className="countdown-card">
      <div className="countdown-badge" style={{ background: badgeColor }}>
        {badgeLabel} {getNumberLabel(ticket)}
      </div>
      <div className="countdown-route">{getRouteLabel(ticket)}</div>
      <div className="countdown-timer">
        {remaining.days > 0 && (
          <>
            <div className="countdown-unit">
              <span className="countdown-num">{String(remaining.days).padStart(2, '0')}</span>
              <span className="countdown-lbl">天</span>
            </div>
            <span className="countdown-separator">:</span>
          </>
        )}
        <div className="countdown-unit">
          <span className="countdown-num">{String(remaining.hours).padStart(2, '0')}</span>
          <span className="countdown-lbl">时</span>
        </div>
        <span className="countdown-separator">:</span>
        <div className="countdown-unit">
          <span className="countdown-num">{String(remaining.minutes).padStart(2, '0')}</span>
          <span className="countdown-lbl">分</span>
        </div>
        <span className="countdown-separator">:</span>
        <div className="countdown-unit">
          <span className="countdown-num">{String(remaining.seconds).padStart(2, '0')}</span>
          <span className="countdown-lbl">秒</span>
        </div>
      </div>
      <div className="countdown-depart-time">
        {depTime && `${formatDateCN(depTime)} ${formatTimeCN(depTime)}`}
      </div>
    </div>
  );
};

export default TripCountdown;
