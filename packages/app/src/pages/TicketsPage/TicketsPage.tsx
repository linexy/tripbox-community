import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  IonAlert,
  IonButton,
  IonContent,
  IonHeader,
  IonPage,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
  useIonRouter,
} from '@ionic/react';
import { Filter } from 'lucide-react';
import { Virtuoso } from 'react-virtuoso';
import { formatFlightCabinClass, formatTrainSeatType, getDateKeyCN, getYearCN, type Ticket } from '@tripbox/shared';
import { useAllTickets } from '../../hooks/useTickets';
import UpcomingTicketCard from '../HomePage/components/UpcomingTicketCard';
import AddTicketFAB from '../../components/ticket/AddTicketFAB';
import TicketFilterSheet, {
  DEFAULT_FILTERS,
  type TicketFilters,
} from '../../components/ticket/TicketFilterSheet';
import { deleteTrainTicket } from '../../db/repositories/trainTicketRepo';
import { deleteFlightTicket } from '../../db/repositories/flightTicketRepo';
import './TicketsPage.css';

interface DayGroup {
  key: string;
  date: string;
  year: string;
  tickets: Ticket[];
}

const UNDATED_GROUP_KEY = 'undated';

function groupByDay(tickets: Ticket[]): DayGroup[] {
  const map = new Map<string, Ticket[]>();
  const undated: Ticket[] = [];

  for (const ticket of tickets) {
    if (!ticket.departureTime) {
      undated.push(ticket);
      continue;
    }

    const key = getDateKeyCN(ticket.departureTime);
    const list = map.get(key);

    if (list) {
      list.push(ticket);
      continue;
    }

    map.set(key, [ticket]);
  }

  const groups = Array.from(map.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, dayTickets]) => {
      const [year, month, day] = key.split('-');
      return {
        key,
        date: `${month}-${day}`,
        year,
        tickets: dayTickets,
      };
    });

  // 无出发时间的票放在最后一组,保证可见可进详情
  if (undated.length > 0) {
    groups.push({
      key: UNDATED_GROUP_KEY,
      date: '未定',
      year: '时间',
      tickets: undated,
    });
  }

  return groups;
}

const SWIPE_THRESHOLD = 130;

const SlideableTicketCard: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const router = useIonRouter();
  const [showDeleteAlert, setShowDeleteAlert] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragging = useRef(false);
  const swipeAxis = useRef<'horizontal' | 'vertical' | null>(null);
  const startX = useRef(0);
  const startY = useRef(0);
  const startOffset = useRef(0);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    dragging.current = true;
    swipeAxis.current = null;
    startX.current = e.touches[0].clientX;
    startY.current = e.touches[0].clientY;
    startOffset.current = offsetX;
  }, [offsetX]);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (!dragging.current) return;
    const dx = e.touches[0].clientX - startX.current;
    const dy = e.touches[0].clientY - startY.current;

    if (swipeAxis.current === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      swipeAxis.current = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
      if (swipeAxis.current === 'horizontal') {
        setIsDragging(true);
      }
    }

    if (swipeAxis.current !== 'horizontal') return;
    const next = Math.min(0, Math.max(-SWIPE_THRESHOLD, startOffset.current + dx));
    setOffsetX(next);
  }, []);

  const onTouchEnd = useCallback(() => {
    dragging.current = false;
    swipeAxis.current = null;
    setIsDragging(false);
    setOffsetX((prev) => (prev < -SWIPE_THRESHOLD / 2 ? -SWIPE_THRESHOLD : 0));
  }, []);

  const close = () => setOffsetX(0);

  const handleEdit = () => {
    close();
    router.push(`/tickets/${ticket.type}/${ticket.id}/edit`);
  };

  const handleDelete = async () => {
    if (ticket.type === 'train') {
      await deleteTrainTicket(ticket.id);
      return;
    }

    await deleteFlightTicket(ticket.id);
  };

  return (
    <>
      <div className="swipe-container">
        <div className="swipe-actions">
          <button className="swipe-btn swipe-btn-edit" onClick={handleEdit}>编辑</button>
          <button
            className="swipe-btn swipe-btn-delete"
            onClick={() => {
              close();
              setShowDeleteAlert(true);
            }}
          >
            删除
          </button>
        </div>

        <div
          className="swipe-card"
          style={{
            transform: `translateX(${offsetX}px)`,
            transition: isDragging ? 'none' : 'transform 0.25s ease',
          }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
        >
          <UpcomingTicketCard ticket={ticket} />
        </div>
      </div>

      <IonAlert
        isOpen={showDeleteAlert}
        onDidDismiss={() => setShowDeleteAlert(false)}
        header="确认删除"
        message="确定要删除这张车票吗？"
        buttons={[
          { text: '取消', role: 'cancel' },
          { text: '删除', role: 'destructive', handler: handleDelete },
        ]}
      />
    </>
  );
};

const TicketsPage: React.FC = () => {
  const [searchText, setSearchText] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [filters, setFilters] = useState<TicketFilters>(DEFAULT_FILTERS);
  const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
  const deferredSearchText = useDeferredValue(searchText);
  const contentRef = useRef<HTMLIonContentElement | null>(null);

  const allTickets = useAllTickets();

  useEffect(() => {
    let mounted = true;

    const attachScrollParent = async () => {
      const scrollEl = await contentRef.current?.getScrollElement();
      if (mounted) {
        setScrollParent(scrollEl ?? null);
      }
    };

    attachScrollParent();

    return () => {
      mounted = false;
    };
  }, []);

  const availableYears = useMemo(() => {
    if (!allTickets) return [];

    const yearSet = new Set<number>();
    for (const ticket of allTickets) {
      if (ticket.departureTime) {
        yearSet.add(getYearCN(ticket.departureTime));
      }
    }

    return Array.from(yearSet).sort((a, b) => b - a);
  }, [allTickets]);

  const hasActiveFilters =
    filters.year !== DEFAULT_FILTERS.year || filters.ticketType !== null;

  const filteredTickets = useMemo(() => {
    if (!allTickets) return [];

    const keyword = deferredSearchText.trim();
    const loweredKeyword = keyword.toLowerCase();

    const result = allTickets.filter((ticket) => {
      if (keyword) {
        if (ticket.type === 'train') {
          const seatLabel = formatTrainSeatType(ticket.seatType) ?? '';
          const match =
            ticket.trainNumber.toLowerCase().includes(loweredKeyword) ||
            ticket.departureStation.toLowerCase().includes(loweredKeyword) ||
            ticket.arrivalStation.toLowerCase().includes(loweredKeyword) ||
            (ticket.trainType?.toLowerCase().includes(loweredKeyword) ?? false) ||
            seatLabel.toLowerCase().includes(loweredKeyword) ||
            (ticket.coachNumber?.toLowerCase().includes(loweredKeyword) ?? false) ||
            (ticket.seatNumber?.toLowerCase().includes(loweredKeyword) ?? false);

          if (!match) return false;
        } else {
          const cabinLabel = formatFlightCabinClass(ticket.cabinClass) ?? '';
          const match =
            ticket.flightNumber.toLowerCase().includes(loweredKeyword) ||
            ticket.departureAirport.toLowerCase().includes(loweredKeyword) ||
            ticket.arrivalAirport.toLowerCase().includes(loweredKeyword) ||
            ticket.departureCity.toLowerCase().includes(loweredKeyword) ||
            ticket.arrivalCity.toLowerCase().includes(loweredKeyword) ||
            ticket.airline.toLowerCase().includes(loweredKeyword) ||
            (ticket.flightType?.toLowerCase().includes(loweredKeyword) ?? false) ||
            cabinLabel.toLowerCase().includes(loweredKeyword) ||
            (ticket.seatNumber?.toLowerCase().includes(loweredKeyword) ?? false);

          if (!match) return false;
        }
      }

      if (filters.year !== null) {
        // 年份筛选时显式排除无出发时间的票
        if (!ticket.departureTime) return false;
        if (getYearCN(ticket.departureTime) !== filters.year) return false;
      }

      if (filters.ticketType && ticket.type !== filters.ticketType) return false;

      return true;
    });

    result.sort((a, b) => {
      const left = a.departureTime ? new Date(a.departureTime).getTime() : Number.NEGATIVE_INFINITY;
      const right = b.departureTime ? new Date(b.departureTime).getTime() : Number.NEGATIVE_INFINITY;
      return right - left;
    });

    return result;
  }, [allTickets, deferredSearchText, filters]);

  const dayGroups = useMemo(() => groupByDay(filteredTickets), [filteredTickets]);
  const isLoading = allTickets === undefined;
  const isEmpty = !isLoading && dayGroups.length === 0;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>车票</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent ref={contentRef} fullscreen>
        <IonHeader collapse="condense">
          <IonToolbar>
            <IonTitle size="large">车票</IonTitle>
          </IonToolbar>
        </IonHeader>

        <div className="tickets-layout">
          <div className="tickets-controls-shell">
            <div className="tickets-controls">
              <IonButton
                fill={hasActiveFilters ? 'solid' : 'outline'}
                size="small"
                onClick={() => setShowFilter(true)}
              >
                <Filter size={16} style={{ marginRight: 4 }} />
                筛选
              </IonButton>

              <IonSearchbar
                placeholder="搜索车次、站点..."
                value={searchText}
                onIonInput={(e) => setSearchText(e.detail.value ?? '')}
                debounce={150}
              />

            </div>
          </div>

          {isLoading && (
            <div className="tickets-state">
              <IonSpinner />
            </div>
          )}

          {isEmpty && (
            <div className="tickets-state tickets-state-empty">
              <h2>
                {deferredSearchText || hasActiveFilters ? '未找到匹配的车票' : '暂无车票'}
              </h2>
              <p>
                {deferredSearchText || hasActiveFilters ? '试试调整筛选条件' : '点击右下角按钮添加车票'}
              </p>
            </div>
          )}

          {!isLoading && dayGroups.length > 0 && (
            <div className="tickets-list">
              <div className="timeline-container">
                <div className="timeline-line" aria-hidden="true" />
                <Virtuoso
                  className="tickets-virtuoso"
                  customScrollParent={scrollParent ?? undefined}
                  data={dayGroups}
                  computeItemKey={(_index, group) => group.key}
                  increaseViewportBy={{ top: 400, bottom: 800 }}
                  itemContent={(_index, group) => (
                    <div className="timeline-item">
                      <div className="timeline-date-section">
                        <div className="timeline-date-badge">
                          <span className="timeline-date">{group.date}</span>
                          <span className="timeline-year">{group.year}</span>
                        </div>
                        <span className="timeline-dot" aria-hidden="true" />
                      </div>

                      <div className="timeline-content">
                        {group.tickets.map((ticket) => (
                          <div className="tickets-row" key={ticket.id}>
                            <div className="tickets-row-card">
                              <SlideableTicketCard ticket={ticket} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                />
              </div>
            </div>
          )}
        </div>

        <AddTicketFAB />
      </IonContent>

      <TicketFilterSheet
        isOpen={showFilter}
        onClose={() => setShowFilter(false)}
        filters={filters}
        onApply={setFilters}
        availableYears={availableYears}
      />
    </IonPage>
  );
};

export default TicketsPage;
