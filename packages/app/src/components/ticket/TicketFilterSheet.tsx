import { useEffect, useState } from 'react';
import {
  IonModal,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButton,
  IonButtons,
} from '@ionic/react';
import type { TicketType } from '@tripbox/shared';
import './TicketFilterSheet.css';

export interface TicketFilters {
  year: number | null;
  ticketType: TicketType | null;
}

export const DEFAULT_FILTERS: TicketFilters = {
  year: null,
  ticketType: null,
};

interface TicketFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  filters: TicketFilters;
  onApply: (filters: TicketFilters) => void;
  availableYears: number[];
}

const MAX_VISIBLE = 7;

const TicketFilterSheet: React.FC<TicketFilterSheetProps> = ({
  isOpen,
  onClose,
  filters,
  onApply,
  availableYears,
}) => {
  const [local, setLocal] = useState<TicketFilters>(filters);
  const [showAllYears, setShowAllYears] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLocal(filters);
      setShowAllYears(false);
    }
  }, [isOpen, filters]);

  const handleTypeToggle = (type: TicketType) => {
    setLocal({ ...local, ticketType: local.ticketType === type ? null : type });
  };

  const handleYearSelect = (year: number | null) => {
    setLocal({ ...local, year });
  };

  const handleApply = () => {
    onApply(local);
    onClose();
  };

  const needCollapse = availableYears.length > MAX_VISIBLE;
  const visibleYears = needCollapse && !showAllYears
    ? availableYears.slice(0, MAX_VISIBLE - 1)
    : availableYears;

  return (
    <IonModal
      isOpen={isOpen}
      onDidDismiss={onClose}
      initialBreakpoint={0.35}
      breakpoints={[0, 0.35, 0.75]}
    >
      <IonHeader className="filter-sheet-header">
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={onClose}>取消</IonButton>
          </IonButtons>
          <IonTitle>筛选</IonTitle>
          <IonButtons slot="end">
            <IonButton strong onClick={handleApply}>确定</IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <div className="filter-sheet-body">
          {/* Ticket type */}
          <div className="filter-section">
            <div className="filter-section-title">票据类型</div>
            <div className="filter-pills filter-pills-2">
              <button
                className={`filter-pill ${local.ticketType === 'train' ? 'active' : ''}`}
                onClick={() => handleTypeToggle('train')}
              >
                火车票
              </button>
              <button
                className={`filter-pill ${local.ticketType === 'flight' ? 'active' : ''}`}
                onClick={() => handleTypeToggle('flight')}
              >
                飞机票
              </button>
            </div>
          </div>

          {/* Year */}
          <div className="filter-section">
            <div className="filter-section-title">年份</div>
            <div className="filter-pills filter-pills-4">
              <button
                className={`filter-pill ${local.year === null ? 'active' : ''}`}
                onClick={() => handleYearSelect(null)}
              >
                全部
              </button>
              {visibleYears.map((y) => (
                <button
                  key={y}
                  className={`filter-pill ${local.year === y ? 'active' : ''}`}
                  onClick={() => handleYearSelect(y)}
                >
                  {y}
                </button>
              ))}
              {needCollapse && !showAllYears && (
                <button
                  className="filter-pill filter-pill-more"
                  onClick={() => setShowAllYears(true)}
                >
                  更多
                </button>
              )}
            </div>
          </div>
        </div>
      </IonContent>
    </IonModal>
  );
};

export default TicketFilterSheet;
