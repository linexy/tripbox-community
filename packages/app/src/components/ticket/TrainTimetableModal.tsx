import { useState, useEffect } from 'react';
import { IonSpinner } from '@ionic/react';
import type { TrainStop } from '../../services/timetableService';
import { fetchTrainTimetable } from '../../services/timetableService';
import './TrainTimetableModal.css';

interface TrainTimetableModalProps {
  isOpen: boolean;
  onClose: () => void;
  trainNumber: string;
  departDate: string;
  fromStation?: string;
  toStation?: string;
}

const TrainTimetableModal: React.FC<TrainTimetableModalProps> = ({
  isOpen,
  onClose,
  trainNumber,
  departDate,
  fromStation,
  toStation,
}) => {
  const [stops, setStops] = useState<TrainStop[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !trainNumber || !departDate) return;

    let cancelled = false;
    setLoading(true);
    setError('');
    fetchTrainTimetable(trainNumber, departDate)
      .then((result) => {
        if (!cancelled) setStops(result.stops);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message || '加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, trainNumber, departDate]);

  if (!isOpen) return null;

  const isHighlighted = (name: string) =>
    name === fromStation || name === toStation;

  const fromIdx = stops.findIndex((s) => s.stationName === fromStation);
  const toIdx = stops.findIndex((s) => s.stationName === toStation);
  const inRange = (idx: number) => {
    if (fromIdx === -1 || toIdx === -1) return false;
    const lo = Math.min(fromIdx, toIdx);
    const hi = Math.max(fromIdx, toIdx);
    return idx >= lo && idx <= hi;
  };

  return (
    <div className="tt-overlay" onClick={onClose}>
      <div className="tt-dialog" onClick={(e) => e.stopPropagation()}>
        {/* Column header - same structure as data rows for alignment */}
        <div className="tt-header">
          <div className="tt-col-tl" />
          <div className="tt-hcol tt-hcol-first">站名</div>
          <div className="tt-hcol">到时</div>
          <div className="tt-hcol">发时</div>
          <div className="tt-hcol">停留</div>
          <div className="tt-hcol tt-hcol-last">晚点</div>
        </div>

        {/* Scrollable body */}
        <div className="tt-body">
          {loading && (
            <div style={{ textAlign: 'center', padding: '32px' }}>
              <IonSpinner />
              <p style={{ color: 'var(--app-text-muted)', marginTop: 8, fontSize: 13 }}>加载时刻表...</p>
            </div>
          )}

          {error && (
            <div style={{ textAlign: 'center', padding: '32px', color: '#e53935', fontSize: 14 }}>
              {error}
            </div>
          )}

          {!loading && !error && stops.length === 0 && (
            <div style={{ textAlign: 'center', padding: '32px', color: 'var(--app-text-muted)', fontSize: 14 }}>
              暂无时刻表信息
            </div>
          )}

          {!loading && !error && stops.length > 0 && (
            <div className="tt-table">
              {stops.map((stop, idx) => {
                const highlighted = isHighlighted(stop.stationName);
                const active = inRange(idx);
                const isFirst = idx === 0;
                const isLast = idx === stops.length - 1;
                const lineAboveActive = !isFirst && inRange(idx) && inRange(idx - 1);
                const lineBelowActive = !isLast && inRange(idx) && inRange(idx + 1);

                return (
                  <div
                    key={stop.stationNo}
                    className={`tt-row ${highlighted ? 'tt-row-hl' : ''}`}
                  >
                    {/* Timeline cell - always 3 parts: top-seg, dot, bot-seg */}
                    <div className="tt-col-tl">
                      <div className={`tt-seg ${isFirst ? 'tt-seg-hide' : ''} ${lineAboveActive ? 'tt-seg-on' : ''}`} />
                      <div className={`tt-dot ${highlighted ? 'tt-dot-hl' : active ? 'tt-dot-on' : ''}`} />
                      <div className={`tt-seg ${isLast ? 'tt-seg-hide' : ''} ${lineBelowActive ? 'tt-seg-on' : ''}`} />
                    </div>

                    <div className={`tt-cell tt-cell-name ${highlighted ? 'tt-cell-hl' : ''}`}>
                      {stop.stationName}
                    </div>
                    <div className={`tt-cell tt-cell-time ${highlighted ? 'tt-cell-hl' : ''}`}>
                      {stop.isStart ? '--:--' : stop.arriveTime}
                    </div>
                    <div className={`tt-cell tt-cell-time ${highlighted ? 'tt-cell-hl' : ''}`}>
                      {stop.isEnd ? '--:--' : stop.departTime}
                    </div>
                    <div className={`tt-cell tt-cell-stay ${highlighted ? 'tt-cell-hl' : ''}`}>
                      {stop.isStart || stop.isEnd
                        ? '--'
                        : stop.stopMinutes > 0
                          ? `${stop.stopMinutes}分`
                          : '--'}
                    </div>
                    <div className={`tt-cell tt-cell-delay ${stop.delayMinutes > 0 ? 'tt-cell-late' : ''}`}>
                      {stop.delayMinutes > 0 ? `${stop.delayMinutes}分` : '正点'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TrainTimetableModal;
