import { useState } from 'react';
import {
  IonButton,
  IonModal,
  IonSelect,
  IonSelectOption,
} from '@ionic/react';
import {
  ArrowLeftRight,
  Banknote,
  Box,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Layers,
  Map,
  MapPin,
  Navigation,
  Receipt,
  TrainFront,
} from 'lucide-react';
import type { TrainSeatType } from '@tripbox/shared';
import { TRAIN_SEAT_LABELS, formatTrainSeatType, trainTicketInputSchema } from '@tripbox/shared';
import type { TrainTicketInput } from '../../db/repositories/trainTicketRepo';
import DateTimeWheelPicker from './DateTimeWheelPicker';
import { formatFormDateTime, mapZodFieldErrors, type FormFieldErrors } from './formValidation';
import './TicketForm.css';

interface TrainTicketFormProps {
  initialValues?: Partial<TrainTicketInput>;
  onSubmit: (data: TrainTicketInput) => void | Promise<void>;
  onCancel: () => void;
  submitLabel?: string;
  showCancelButton?: boolean;
}

const SEAT_TYPE_OPTIONS = Array.from(new Set(Object.values(TRAIN_SEAT_LABELS)));
const FIELD_LABELS: Record<string, string> = {
  trainNumber: '车次号',
  departureStation: '出发站',
  arrivalStation: '到达站',
  departureTime: '出发时间',
  arrivalTime: '到达时间',
  seatType: '座位等级',
  ticketPrice: '票价',
  distance: '里程',
  orderNumber: '订单号',
  coachNumber: '车厢号',
  seatNumber: '座位号',
  trainType: '车型',
  checkingPort: '检票口',
  notes: '备注',
};

const DETAIL_FIELDS = new Set([
  'orderNumber',
  'coachNumber',
  'seatNumber',
  'trainType',
  'distance',
  'checkingPort',
  'notes',
]);

const TrainTicketForm: React.FC<TrainTicketFormProps> = ({
  initialValues,
  onSubmit,
  onCancel,
  submitLabel = '保存',
  showCancelButton = true,
}) => {
  const [trainNumber, setTrainNumber] = useState(initialValues?.trainNumber ?? '');
  const [trainType, setTrainType] = useState(initialValues?.trainType ?? '');
  const [departureStation, setDepartureStation] = useState(initialValues?.departureStation ?? '');
  const [arrivalStation, setArrivalStation] = useState(initialValues?.arrivalStation ?? '');
  const [departureTime, setDepartureTime] = useState(initialValues?.departureTime ?? '');
  const [arrivalTime, setArrivalTime] = useState(initialValues?.arrivalTime ?? '');
  const [seatType, setSeatType] = useState<TrainSeatType>(
    // 库存值可能是英文 key,经 formatTrainSeatType 归一为中文标签,保证下拉正确显示
    formatTrainSeatType(initialValues?.seatType ?? '二等座'),
  );
  const [coachNumber, setCoachNumber] = useState(initialValues?.coachNumber ?? '');
  const [seatNumber, setSeatNumber] = useState(initialValues?.seatNumber ?? '');
  const [ticketPrice, setTicketPrice] = useState(
    initialValues?.ticketPrice != null ? String(initialValues.ticketPrice / 100) : '',
  );
  const [distance, setDistance] = useState(
    initialValues?.distance != null ? String(initialValues.distance) : '',
  );
  const [orderNumber, setOrderNumber] = useState(initialValues?.orderNumber ?? '');
  const [checkingPort, setCheckingPort] = useState(initialValues?.checkingPort ?? '');
  const [notes, setNotes] = useState(initialValues?.notes ?? '');

  const [showDepartPicker, setShowDepartPicker] = useState(false);
  const [showArrivePicker, setShowArrivePicker] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const clearError = (field: string) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setSubmitError('');
  };

  const buildData = (): TrainTicketInput => {
    const normalizedPrice = ticketPrice.trim();
    const normalizedDistance = distance.trim();
    const priceFen = normalizedPrice ? Math.round(Number(normalizedPrice) * 100) : null;
    const distanceValue = normalizedDistance ? Number(normalizedDistance) : null;
    const durationMinutes =
      departureTime && arrivalTime
        ? Math.round((new Date(arrivalTime).getTime() - new Date(departureTime).getTime()) / 60000)
        : null;

    const normalizedDepartureStation = departureStation.trim();
    const normalizedArrivalStation = arrivalStation.trim();
    const keepDepartureCode = normalizedDepartureStation === (initialValues?.departureStation?.trim() ?? '');
    const keepArrivalCode = normalizedArrivalStation === (initialValues?.arrivalStation?.trim() ?? '');

    return {
      trainNumber: trainNumber.trim().toUpperCase(),
      trainType: trainType.trim() || null,
      departureStation: normalizedDepartureStation,
      arrivalStation: normalizedArrivalStation,
      departureStationCode: keepDepartureCode ? (initialValues?.departureStationCode ?? null) : null,
      arrivalStationCode: keepArrivalCode ? (initialValues?.arrivalStationCode ?? null) : null,
      departureTime: departureTime || null,
      arrivalTime: arrivalTime || null,
      durationMinutes,
      distance: distanceValue,
      seatType,
      coachNumber: coachNumber.trim() || null,
      seatNumber: seatNumber.trim() || null,
      ticketPrice: priceFen,
      orderNumber: orderNumber.trim() || null,
      checkingPort: checkingPort.trim() || null,
      source: initialValues?.source ?? 'manual',
      notes: notes.trim() || null,
      tags: initialValues?.tags ?? [],
    };
  };

  const validate = (data: TrainTicketInput) => {
    const nextErrors: FormFieldErrors = {};

    // 先合并 zod 错误,再用手工友好提示覆盖
    const parsed = trainTicketInputSchema.safeParse(data);
    if (!parsed.success) {
      Object.assign(nextErrors, mapZodFieldErrors(parsed.error, FIELD_LABELS));
    }

    if (ticketPrice.trim() && Number.isNaN(Number(ticketPrice))) {
      nextErrors.ticketPrice = '票价格式不正确';
    }

    if (distance.trim() && Number.isNaN(Number(distance))) {
      nextErrors.distance = '里程格式不正确';
    }

    if (Object.keys(nextErrors).some((key) => DETAIL_FIELDS.has(key))) {
      setShowDetails(true);
    }

    setFieldErrors(nextErrors);
    return parsed.success && Object.keys(nextErrors).length === 0 ? parsed.data : null;
  };

  const handleSubmit = async () => {
    const data = buildData();
    const validated = validate(data);
    if (!validated) return;

    try {
      setIsSubmitting(true);
      setSubmitError('');
      await onSubmit(validated);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '保存失败，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  const seatTypeOptions = SEAT_TYPE_OPTIONS.includes(seatType)
    ? SEAT_TYPE_OPTIONS
    : [seatType, ...SEAT_TYPE_OPTIONS];

  return (
    <div className="ticket-form">
      <div className="ticket-form-hero">
        <div className="ticket-form-hero-station">
          <label>出发站</label>
          <input
            className={fieldErrors.departureStation ? 'ticket-form-input-error' : undefined}
            placeholder="广州南"
            value={departureStation}
            onChange={(e) => {
              setDepartureStation(e.target.value);
              clearError('departureStation');
            }}
          />
          {fieldErrors.departureStation && (
            <div className="ticket-form-error-text ticket-form-error-text-hero">{fieldErrors.departureStation}</div>
          )}
        </div>
        <div className="ticket-form-hero-icon" aria-hidden="true">
          <ArrowLeftRight size={20} strokeWidth={2} />
        </div>
        <div className="ticket-form-hero-station">
          <label>到达站</label>
          <input
            className={fieldErrors.arrivalStation ? 'ticket-form-input-error' : undefined}
            placeholder="韶关"
            value={arrivalStation}
            onChange={(e) => {
              setArrivalStation(e.target.value);
              clearError('arrivalStation');
            }}
          />
          {fieldErrors.arrivalStation && (
            <div className="ticket-form-error-text ticket-form-error-text-hero">{fieldErrors.arrivalStation}</div>
          )}
        </div>
      </div>

      <div className="ticket-form-section">
        <div className={`ticket-form-row ${fieldErrors.departureTime ? 'has-error' : ''}`} onClick={() => setShowDepartPicker(true)}>
          <Clock className="ticket-form-row-icon" size={20} />
          <span className="ticket-form-row-label">出发时间</span>
          <span className="ticket-form-row-value">
            {departureTime ? formatFormDateTime(departureTime) : <span className="ticket-form-row-placeholder">请选择时间</span>}
          </span>
          <ChevronRight className="ticket-form-row-chevron" size={20} />
        </div>
        {fieldErrors.departureTime && <div className="ticket-form-error-text ticket-form-row-error">{fieldErrors.departureTime}</div>}

        <div className={`ticket-form-row ${fieldErrors.arrivalTime ? 'has-error' : ''}`} onClick={() => setShowArrivePicker(true)}>
          <Clock className="ticket-form-row-icon" size={20} />
          <span className="ticket-form-row-label">到达时间</span>
          <span className="ticket-form-row-value">
            {arrivalTime ? formatFormDateTime(arrivalTime) : <span className="ticket-form-row-placeholder">请选择时间</span>}
          </span>
          <ChevronRight className="ticket-form-row-chevron" size={20} />
        </div>
        {fieldErrors.arrivalTime && <div className="ticket-form-error-text ticket-form-row-error">{fieldErrors.arrivalTime}</div>}

        <div className={`ticket-form-row ${fieldErrors.trainNumber ? 'has-error' : ''}`}>
          <TrainFront className="ticket-form-row-icon" size={20} />
          <span className="ticket-form-row-label">车次号</span>
          <div className="ticket-form-row-value">
            <input
              className={fieldErrors.trainNumber ? 'ticket-form-input-error' : undefined}
              placeholder="例如：G1001"
              value={trainNumber}
              onChange={(e) => {
                setTrainNumber(e.target.value);
                clearError('trainNumber');
              }}
            />
          </div>
        </div>
        {fieldErrors.trainNumber && <div className="ticket-form-error-text ticket-form-row-error">{fieldErrors.trainNumber}</div>}

        <div className={`ticket-form-row ${fieldErrors.ticketPrice ? 'has-error' : ''}`}>
          <Banknote className="ticket-form-row-icon" size={20} />
          <span className="ticket-form-row-label">票价</span>
          <div className="ticket-form-row-value">
            <input
              className={fieldErrors.ticketPrice ? 'ticket-form-input-error' : undefined}
              type="number"
              inputMode="decimal"
              placeholder="¥0.00"
              value={ticketPrice}
              onChange={(e) => {
                setTicketPrice(e.target.value);
                clearError('ticketPrice');
              }}
            />
          </div>
        </div>
        {fieldErrors.ticketPrice && <div className="ticket-form-error-text ticket-form-row-error">{fieldErrors.ticketPrice}</div>}
      </div>

      <div className="ticket-form-section">
        <div className="ticket-form-details-toggle" onClick={() => setShowDetails(!showDetails)}>
          <span>更多详情</span>
          <ChevronDown
            className={`ticket-form-details-chevron ${showDetails ? 'expanded' : ''}`}
            size={20}
          />
        </div>

        <div className={`ticket-form-details-body ${showDetails ? 'expanded' : ''}`}>
          <div className="ticket-form-details-grid">
            <div className={`ticket-form-grid-field ${fieldErrors.orderNumber ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Receipt size={16} />
                订单号
              </label>
              <input
                className={fieldErrors.orderNumber ? 'ticket-form-input-error' : undefined}
                placeholder="12306 订单号"
                value={orderNumber}
                onChange={(e) => {
                  setOrderNumber(e.target.value);
                  clearError('orderNumber');
                }}
              />
              {fieldErrors.orderNumber && <div className="ticket-form-error-text">{fieldErrors.orderNumber}</div>}
            </div>

            <div className="ticket-form-grid-field">
              <label className="ticket-form-grid-field-label">
                <Layers size={16} />
                座位等级
              </label>
              <IonSelect
                interface="action-sheet"
                value={seatType}
                onIonChange={(e) => {
                  setSeatType(e.detail.value);
                  clearError('seatType');
                }}
                cancelText="取消"
              >
                {seatTypeOptions.map((value) => (
                  <IonSelectOption key={value} value={value}>
                    {value}
                  </IonSelectOption>
                ))}
              </IonSelect>
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.coachNumber ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Box size={16} />
                车厢号
              </label>
              <input
                className={fieldErrors.coachNumber ? 'ticket-form-input-error' : undefined}
                placeholder="如 05"
                value={coachNumber}
                onChange={(e) => {
                  setCoachNumber(e.target.value);
                  clearError('coachNumber');
                }}
              />
              {fieldErrors.coachNumber && <div className="ticket-form-error-text">{fieldErrors.coachNumber}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.seatNumber ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Navigation size={16} />
                座位号
              </label>
              <input
                className={fieldErrors.seatNumber ? 'ticket-form-input-error' : undefined}
                placeholder="如 12A"
                value={seatNumber}
                onChange={(e) => {
                  setSeatNumber(e.target.value);
                  clearError('seatNumber');
                }}
              />
              {fieldErrors.seatNumber && <div className="ticket-form-error-text">{fieldErrors.seatNumber}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.trainType ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <TrainFront size={16} />
                车型
              </label>
              <input
                className={fieldErrors.trainType ? 'ticket-form-input-error' : undefined}
                placeholder="选填，如 CR400AF"
                value={trainType}
                onChange={(e) => {
                  setTrainType(e.target.value);
                  clearError('trainType');
                }}
              />
              {fieldErrors.trainType && <div className="ticket-form-error-text">{fieldErrors.trainType}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.distance ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Map size={16} />
                里程 (km)
              </label>
              <input
                className={fieldErrors.distance ? 'ticket-form-input-error' : undefined}
                type="number"
                inputMode="decimal"
                placeholder="如 1318"
                value={distance}
                onChange={(e) => {
                  setDistance(e.target.value);
                  clearError('distance');
                }}
              />
              {fieldErrors.distance && <div className="ticket-form-error-text">{fieldErrors.distance}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.checkingPort ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <MapPin size={16} />
                检票口
              </label>
              <input
                className={fieldErrors.checkingPort ? 'ticket-form-input-error' : undefined}
                placeholder="如 A12"
                value={checkingPort}
                onChange={(e) => {
                  setCheckingPort(e.target.value);
                  clearError('checkingPort');
                }}
              />
              {fieldErrors.checkingPort && <div className="ticket-form-error-text">{fieldErrors.checkingPort}</div>}
            </div>

            <div className={`ticket-form-grid-field full-width ${fieldErrors.notes ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <FileText size={16} />
                备注
              </label>
              <textarea
                className={fieldErrors.notes ? 'ticket-form-input-error' : undefined}
                placeholder="可选备注"
                rows={2}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  clearError('notes');
                }}
              />
              {fieldErrors.notes && <div className="ticket-form-error-text">{fieldErrors.notes}</div>}
            </div>
          </div>
        </div>
      </div>

      {(submitError || fieldErrors.form) && (
        <div className="ticket-form-submit-error">{submitError || fieldErrors.form}</div>
      )}

      <div className="ticket-form-submit">
        <IonButton expand="block" onClick={handleSubmit} disabled={isSubmitting}>
          {submitLabel}
        </IonButton>
        {showCancelButton && (
          <IonButton fill="clear" expand="block" onClick={onCancel} disabled={isSubmitting}>
            取消
          </IonButton>
        )}
      </div>

      <IonModal
        isOpen={showDepartPicker}
        onDidDismiss={() => setShowDepartPicker(false)}
        initialBreakpoint={0.36}
        breakpoints={[0, 0.36]}
      >
        <DateTimeWheelPicker
          title="选择出发时间"
          value={departureTime}
          onConfirm={(iso) => {
            setDepartureTime(iso);
            clearError('departureTime');
            setShowDepartPicker(false);
          }}
          onCancel={() => setShowDepartPicker(false)}
        />
      </IonModal>

      <IonModal
        isOpen={showArrivePicker}
        onDidDismiss={() => setShowArrivePicker(false)}
        initialBreakpoint={0.36}
        breakpoints={[0, 0.36]}
      >
        <DateTimeWheelPicker
          title="选择到达时间"
          value={arrivalTime}
          onConfirm={(iso) => {
            setArrivalTime(iso);
            clearError('arrivalTime');
            setShowArrivePicker(false);
          }}
          onCancel={() => setShowArrivePicker(false)}
        />
      </IonModal>
    </div>
  );
};

export default TrainTicketForm;
