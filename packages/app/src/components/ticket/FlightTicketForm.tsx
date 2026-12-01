import { useState } from 'react';
import {
  IonButton,
  IonModal,
} from '@ionic/react';
import {
  ArrowLeftRight,
  Banknote,
  Bookmark,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  FileText,
  Layers,
  Map,
  MapPin,
  Navigation,
  Plane,
} from 'lucide-react';
import { flightTicketInputSchema } from '@tripbox/shared';
import type { FlightTicketInput } from '../../db/repositories/flightTicketRepo';
import { extractAirportCode, resolveAirportInfo } from '../../services/stationService';
import DateTimeWheelPicker from './DateTimeWheelPicker';
import { formatFormDateTime, mapZodFieldErrors, type FormFieldErrors } from './formValidation';
import './TicketForm.css';

interface FlightTicketFormProps {
  initialValues?: Partial<FlightTicketInput>;
  onSubmit: (data: FlightTicketInput) => void | Promise<void>;
  onCancel: () => void;
  submitLabel?: string;
  showCancelButton?: boolean;
}


const FIELD_LABELS: Record<string, string> = {
  flightNumber: '航班号',
  airline: '航空公司',
  departureAirport: '出发机场',
  arrivalAirport: '到达机场',
  departureCity: '出发城市',
  arrivalCity: '到达城市',
  departureTime: '出发时间',
  arrivalTime: '到达时间',
  cabinClass: '舱位类型',
  seatNumber: '座位号',
  flightType: '机型',
  tailNumber: '注册号',
  flightAge: '机龄',
  departureTerminal: '出发航站楼',
  arrivalTerminal: '到达航站楼',
  ticketPrice: '票价',
  distance: '距离',
  bookingReference: 'PNR',
  notes: '备注',
};

const DETAIL_FIELDS = new Set([
  'airline',
  'departureCity',
  'arrivalCity',
  'seatNumber',
  'flightType',
  'tailNumber',
  'flightAge',
  'departureTerminal',
  'arrivalTerminal',
  'distance',
  'bookingReference',
  'notes',
]);

const FlightTicketForm: React.FC<FlightTicketFormProps> = ({
  initialValues,
  onSubmit,
  onCancel,
  submitLabel = '保存',
  showCancelButton = true,
}) => {
  const [flightNumber, setFlightNumber] = useState(initialValues?.flightNumber ?? '');
  const [airline, setAirline] = useState(initialValues?.airline ?? '');
  const [departureAirport, setDepartureAirport] = useState(initialValues?.departureAirport ?? '');
  const [arrivalAirport, setArrivalAirport] = useState(initialValues?.arrivalAirport ?? '');
  const [departureCity, setDepartureCity] = useState(initialValues?.departureCity ?? '');
  const [arrivalCity, setArrivalCity] = useState(initialValues?.arrivalCity ?? '');
  const [departureTime, setDepartureTime] = useState(initialValues?.departureTime ?? '');
  const [arrivalTime, setArrivalTime] = useState(initialValues?.arrivalTime ?? '');
  const [cabinClassInput, setCabinClassInput] = useState(initialValues?.cabinClass ?? '经济舱');
  const [seatNumber, setSeatNumber] = useState(initialValues?.seatNumber ?? '');
  const [flightType, setFlightType] = useState(initialValues?.flightType ?? '');
  const [tailNumber, setTailNumber] = useState(initialValues?.tailNumber ?? '');
  const [flightAge, setFlightAge] = useState(
    initialValues?.flightAge != null ? String(initialValues.flightAge) : '',
  );
  const [departureTerminal, setDepartureTerminal] = useState(initialValues?.departureTerminal ?? '');
  const [arrivalTerminal, setArrivalTerminal] = useState(initialValues?.arrivalTerminal ?? '');
  const [ticketPrice, setTicketPrice] = useState(
    initialValues?.ticketPrice != null ? String(initialValues.ticketPrice / 100) : '',
  );
  const [distance, setDistance] = useState(
    initialValues?.distance != null ? String(initialValues.distance) : '',
  );
  const [bookingReference, setBookingReference] = useState(initialValues?.bookingReference ?? '');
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

  const buildData = async (): Promise<FlightTicketInput> => {
    const normalizedPrice = ticketPrice.trim();
    const normalizedDistance = distance.trim();
    const normalizedFlightAge = flightAge.trim();
    const normalizedCabinClass = cabinClassInput.trim();
    const normalizedFlightNumber = flightNumber.trim().toUpperCase();
    const normalizedDepartureAirport = departureAirport.trim();
    const normalizedArrivalAirport = arrivalAirport.trim();
    const normalizedDepartureCity = departureCity.trim();
    const normalizedArrivalCity = arrivalCity.trim();
    const priceFen = normalizedPrice ? Math.round(Number(normalizedPrice) * 100) : null;
    const distanceValue = normalizedDistance ? Number(normalizedDistance) : null;
    const flightAgeValue = normalizedFlightAge ? Number(normalizedFlightAge) : null;
    const durationMinutes =
      departureTime && arrivalTime
        ? Math.round((new Date(arrivalTime).getTime() - new Date(departureTime).getTime()) / 60000)
        : 0;
    const cabinClass = normalizedCabinClass || '经济舱';
    // 推断结果必须是"两位字母数字且至少含一个字母"才视为有效 IATA 码
    const inferredPrefix = normalizedFlightNumber.match(/^[A-Z0-9]{2}/u)?.[0] ?? null;
    const inferredAirlineIata =
      inferredPrefix && /^[A-Z0-9]{2}$/i.test(inferredPrefix) && /[A-Z]/i.test(inferredPrefix)
        ? inferredPrefix
        : null;
    const [resolvedDeparture, resolvedArrival] = await Promise.all([
      resolveAirportInfo({
        airport: normalizedDepartureAirport,
        city: normalizedDepartureCity,
      }).catch(() => null),
      resolveAirportInfo({
        airport: normalizedArrivalAirport,
        city: normalizedArrivalCity,
      }).catch(() => null),
    ]);
    const keepExistingDepartureIata =
      normalizedDepartureAirport === (initialValues?.departureAirport?.trim() ?? '')
      && normalizedDepartureCity === (initialValues?.departureCity?.trim() ?? '');
    const keepExistingArrivalIata =
      normalizedArrivalAirport === (initialValues?.arrivalAirport?.trim() ?? '')
      && normalizedArrivalCity === (initialValues?.arrivalCity?.trim() ?? '');

    const keepExistingAirlineIata =
      normalizedFlightNumber === (initialValues?.flightNumber?.trim().toUpperCase() ?? '');

    return {
      flightNumber: normalizedFlightNumber,
      airline: airline.trim(),
      airlineIata: keepExistingAirlineIata
        ? (initialValues?.airlineIata ?? inferredAirlineIata ?? null)
        : (inferredAirlineIata ?? null),
      departureAirport: resolvedDeparture?.airport_name ?? normalizedDepartureAirport,
      arrivalAirport: resolvedArrival?.airport_name ?? normalizedArrivalAirport,
      departureAirportIata:
        resolvedDeparture?.airport_code
        ?? extractAirportCode(normalizedDepartureAirport)
        ?? extractAirportCode(normalizedDepartureCity)
        ?? (keepExistingDepartureIata ? initialValues?.departureAirportIata ?? null : null),
      arrivalAirportIata:
        resolvedArrival?.airport_code
        ?? extractAirportCode(normalizedArrivalAirport)
        ?? extractAirportCode(normalizedArrivalCity)
        ?? (keepExistingArrivalIata ? initialValues?.arrivalAirportIata ?? null : null),
      departureCity: resolvedDeparture?.city ?? normalizedDepartureCity,
      arrivalCity: resolvedArrival?.city ?? normalizedArrivalCity,
      departureTime: departureTime || '',
      arrivalTime: arrivalTime || '',
      durationMinutes,
      distance: distanceValue,
      cabinClass,
      seatNumber: seatNumber.trim() || null,
      flightType: flightType.trim() || null,
      tailNumber: tailNumber.trim() || null,
      flightAge: flightAgeValue,
      departureTerminal: departureTerminal.trim() || null,
      arrivalTerminal: arrivalTerminal.trim() || null,
      ticketPrice: priceFen,
      bookingReference: bookingReference.trim() || null,
      source: initialValues?.source ?? 'manual',
      notes: notes.trim() || null,
      tags: initialValues?.tags ?? [],
    };
  };

  const validate = (data: FlightTicketInput) => {
    const nextErrors: FormFieldErrors = {};

    // 先合并 zod 错误,再用手工友好提示覆盖
    const parsed = flightTicketInputSchema.safeParse(data);
    if (!parsed.success) {
      Object.assign(nextErrors, mapZodFieldErrors(parsed.error, FIELD_LABELS));
    }

    if (ticketPrice.trim() && Number.isNaN(Number(ticketPrice))) {
      nextErrors.ticketPrice = '票价格式不正确';
    }

    if (distance.trim() && Number.isNaN(Number(distance))) {
      nextErrors.distance = '距离格式不正确';
    }

    if (flightAge.trim() && Number.isNaN(Number(flightAge))) {
      nextErrors.flightAge = '机龄格式不正确';
    }

    if (Object.keys(nextErrors).some((key) => DETAIL_FIELDS.has(key))) {
      setShowDetails(true);
    }

    setFieldErrors(nextErrors);
    return parsed.success && Object.keys(nextErrors).length === 0 ? parsed.data : null;
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;

    try {
      setIsSubmitting(true);
      setSubmitError('');
      const data = await buildData();
      const validated = validate(data);
      if (!validated) return;

      await onSubmit(validated);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '保存失败，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="ticket-form">
      <div className="ticket-form-hero">
        <div className="ticket-form-hero-station">
          <label>出发机场</label>
          <input
            className={fieldErrors.departureAirport ? 'ticket-form-input-error' : undefined}
            placeholder="出发机场"
            value={departureAirport}
            onChange={(e) => {
              setDepartureAirport(e.target.value);
              clearError('departureAirport');
            }}
          />
          {fieldErrors.departureAirport && (
            <div className="ticket-form-error-text ticket-form-error-text-hero">{fieldErrors.departureAirport}</div>
          )}
        </div>
        <div className="ticket-form-hero-icon" aria-hidden="true">
          <ArrowLeftRight size={20} strokeWidth={2} />
        </div>
        <div className="ticket-form-hero-station">
          <label>到达机场</label>
          <input
            className={fieldErrors.arrivalAirport ? 'ticket-form-input-error' : undefined}
            placeholder="到达机场"
            value={arrivalAirport}
            onChange={(e) => {
              setArrivalAirport(e.target.value);
              clearError('arrivalAirport');
            }}
          />
          {fieldErrors.arrivalAirport && (
            <div className="ticket-form-error-text ticket-form-error-text-hero">{fieldErrors.arrivalAirport}</div>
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

        <div className={`ticket-form-row ${fieldErrors.flightNumber ? 'has-error' : ''}`}>
          <Plane className="ticket-form-row-icon" size={20} />
          <span className="ticket-form-row-label">航班号</span>
          <div className="ticket-form-row-value">
            <input
              className={fieldErrors.flightNumber ? 'ticket-form-input-error' : undefined}
              placeholder="例如：CA1234"
              value={flightNumber}
              onChange={(e) => {
                setFlightNumber(e.target.value);
                clearError('flightNumber');
              }}
            />
          </div>
        </div>
        {fieldErrors.flightNumber && <div className="ticket-form-error-text ticket-form-row-error">{fieldErrors.flightNumber}</div>}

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
            <div className={`ticket-form-grid-field ${fieldErrors.airline ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Building2 size={16} />
                航空公司
              </label>
              <input
                className={fieldErrors.airline ? 'ticket-form-input-error' : undefined}
                placeholder="如 中国国航"
                value={airline}
                onChange={(e) => {
                  setAirline(e.target.value);
                  clearError('airline');
                }}
              />
              {fieldErrors.airline && <div className="ticket-form-error-text">{fieldErrors.airline}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.cabinClass ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Layers size={16} />
                舱位等级
              </label>
              <input
                className={fieldErrors.cabinClass ? 'ticket-form-input-error' : undefined}
                placeholder="如 经济舱 / 公务舱 / 超经舱"
                value={cabinClassInput}
                onChange={(e) => {
                  setCabinClassInput(e.target.value);
                  clearError('cabinClass');
                }}
              />
              {fieldErrors.cabinClass && <div className="ticket-form-error-text">{fieldErrors.cabinClass}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.departureCity ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <MapPin size={16} />
                出发城市
              </label>
              <input
                className={fieldErrors.departureCity ? 'ticket-form-input-error' : undefined}
                placeholder="如 北京"
                value={departureCity}
                onChange={(e) => {
                  setDepartureCity(e.target.value);
                  clearError('departureCity');
                }}
              />
              {fieldErrors.departureCity && <div className="ticket-form-error-text">{fieldErrors.departureCity}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.arrivalCity ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <MapPin size={16} />
                到达城市
              </label>
              <input
                className={fieldErrors.arrivalCity ? 'ticket-form-input-error' : undefined}
                placeholder="如 上海"
                value={arrivalCity}
                onChange={(e) => {
                  setArrivalCity(e.target.value);
                  clearError('arrivalCity');
                }}
              />
              {fieldErrors.arrivalCity && <div className="ticket-form-error-text">{fieldErrors.arrivalCity}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.seatNumber ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Navigation size={16} />
                座位号
              </label>
              <input
                className={fieldErrors.seatNumber ? 'ticket-form-input-error' : undefined}
                placeholder="如 32A"
                value={seatNumber}
                onChange={(e) => {
                  setSeatNumber(e.target.value);
                  clearError('seatNumber');
                }}
              />
              {fieldErrors.seatNumber && <div className="ticket-form-error-text">{fieldErrors.seatNumber}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.flightType ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Cpu size={16} />
                机型
              </label>
              <input
                className={fieldErrors.flightType ? 'ticket-form-input-error' : undefined}
                placeholder="如 B737-800"
                value={flightType}
                onChange={(e) => {
                  setFlightType(e.target.value);
                  clearError('flightType');
                }}
              />
              {fieldErrors.flightType && <div className="ticket-form-error-text">{fieldErrors.flightType}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.tailNumber ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Bookmark size={16} />
                注册号
              </label>
              <input
                className={fieldErrors.tailNumber ? 'ticket-form-input-error' : undefined}
                placeholder="如 B-6067"
                value={tailNumber}
                onChange={(e) => {
                  setTailNumber(e.target.value);
                  clearError('tailNumber');
                }}
              />
              {fieldErrors.tailNumber && <div className="ticket-form-error-text">{fieldErrors.tailNumber}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.flightAge ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Calendar size={16} />
                机龄 (年)
              </label>
              <input
                className={fieldErrors.flightAge ? 'ticket-form-input-error' : undefined}
                type="number"
                inputMode="decimal"
                placeholder="如 5.2"
                value={flightAge}
                onChange={(e) => {
                  setFlightAge(e.target.value);
                  clearError('flightAge');
                }}
              />
              {fieldErrors.flightAge && <div className="ticket-form-error-text">{fieldErrors.flightAge}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.distance ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <Map size={16} />
                距离 (km)
              </label>
              <input
                className={fieldErrors.distance ? 'ticket-form-input-error' : undefined}
                type="number"
                inputMode="decimal"
                placeholder="如 1200"
                value={distance}
                onChange={(e) => {
                  setDistance(e.target.value);
                  clearError('distance');
                }}
              />
              {fieldErrors.distance && <div className="ticket-form-error-text">{fieldErrors.distance}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.departureTerminal ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <MapPin size={16} />
                出发航站楼
              </label>
              <input
                className={fieldErrors.departureTerminal ? 'ticket-form-input-error' : undefined}
                placeholder="如 T3"
                value={departureTerminal}
                onChange={(e) => {
                  setDepartureTerminal(e.target.value);
                  clearError('departureTerminal');
                }}
              />
              {fieldErrors.departureTerminal && <div className="ticket-form-error-text">{fieldErrors.departureTerminal}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.arrivalTerminal ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <MapPin size={16} />
                到达航站楼
              </label>
              <input
                className={fieldErrors.arrivalTerminal ? 'ticket-form-input-error' : undefined}
                placeholder="如 T2"
                value={arrivalTerminal}
                onChange={(e) => {
                  setArrivalTerminal(e.target.value);
                  clearError('arrivalTerminal');
                }}
              />
              {fieldErrors.arrivalTerminal && <div className="ticket-form-error-text">{fieldErrors.arrivalTerminal}</div>}
            </div>

            <div className={`ticket-form-grid-field ${fieldErrors.bookingReference ? 'has-error' : ''}`}>
              <label className="ticket-form-grid-field-label">
                <FileText size={16} />
                PNR
              </label>
              <input
                className={fieldErrors.bookingReference ? 'ticket-form-input-error' : undefined}
                placeholder="如 ABC123"
                value={bookingReference}
                onChange={(e) => {
                  setBookingReference(e.target.value);
                  clearError('bookingReference');
                }}
              />
              {fieldErrors.bookingReference && <div className="ticket-form-error-text">{fieldErrors.bookingReference}</div>}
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

export default FlightTicketForm;
