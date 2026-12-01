import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { getCurrentYearCN } from '@tripbox/shared';
import './DateTimeWheelPicker.css';

/* ---- constants ---- */
const ITEM_H = 40;
const VISIBLE = 7;
const WHEEL_H = ITEM_H * VISIBLE; // 280px
const PAD = ITEM_H * Math.floor(VISIBLE / 2); // 120px

/* ---- single wheel column ---- */
interface ColItem {
  value: number;
  label: string;
}

const WheelColumn: React.FC<{
  items: ColItem[];
  selected: number;
  onChange: (v: number) => void;
}> = ({ items, selected, onChange }) => {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const suppressScroll = useRef(false);
  const stopEventPropagation = useCallback((event: { stopPropagation: () => void }) => {
    event.stopPropagation();
  }, []);

  // scroll to `selected` on mount & when items/selected change externally
  useEffect(() => {
    const idx = items.findIndex((i) => i.value === selected);
    if (idx < 0) return;
    const target = idx * ITEM_H;

    const doScroll = () => {
      if (!ref.current) return;
      if (Math.abs(ref.current.scrollTop - target) < 2) return;
      suppressScroll.current = true;
      ref.current.scrollTo({ top: target, behavior: 'auto' });
      requestAnimationFrame(() => {
        suppressScroll.current = false;
      });
    };

    // Scroll immediately + retry after modal animation settles
    doScroll();
    const t1 = setTimeout(doScroll, 50);
    const t2 = setTimeout(doScroll, 300);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [items, selected]);

  useEffect(() => () => {
    clearTimeout(timer.current);
  }, []);

  const handleScroll = useCallback(() => {
    if (suppressScroll.current) return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const idx = Math.round(el.scrollTop / ITEM_H);
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      if (items[clamped] && items[clamped].value !== selected) {
        onChange(items[clamped].value);
      }
    }, 60);
  }, [items, selected, onChange]);

  return (
    <div
      ref={ref}
      className="wheel-col"
      style={{ height: WHEEL_H }}
      onScroll={handleScroll}
      onPointerDownCapture={stopEventPropagation}
      onPointerMoveCapture={stopEventPropagation}
      onTouchStartCapture={stopEventPropagation}
      onTouchMoveCapture={stopEventPropagation}
    >
      <div className="wheel-spacer" style={{ height: PAD }} />
      {items.map((item) => (
        <div key={item.value} className="wheel-item" style={{ height: ITEM_H }}>
          {item.label}
        </div>
      ))}
      <div className="wheel-spacer" style={{ height: PAD }} />
    </div>
  );
};

/* ---- data helpers ---- */
const YEAR_START = getCurrentYearCN() - 10;
const YEAR_COUNT = 13; // 当前年 -10 ~ +2
const YEARS: ColItem[] = Array.from({ length: YEAR_COUNT }, (_, i) => ({
  value: YEAR_START + i,
  label: `${YEAR_START + i}`,
}));
const MONTHS: ColItem[] = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: `${i + 1}`,
}));
const HOURS: ColItem[] = Array.from({ length: 24 }, (_, i) => ({
  value: i,
  label: String(i).padStart(2, '0'),
}));
const MINUTES: ColItem[] = Array.from({ length: 60 }, (_, i) => ({
  value: i,
  label: String(i).padStart(2, '0'),
}));

function makeDays(n: number): ColItem[] {
  return Array.from({ length: n }, (_, i) => ({
    value: i + 1,
    label: `${i + 1}`,
  }));
}

// 按 Asia/Shanghai 语义解析初始时间
const CST_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parseInitial(value: string | undefined) {
  let d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) {
    d = new Date();
  }

  const parts = CST_PARTS_FORMATTER.formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour'),
    minute: pick('minute'),
  };
}

/* ---- main component ---- */
interface DateTimeWheelPickerProps {
  title: string;
  value: string | undefined;
  onConfirm: (iso: string) => void;
  onCancel: () => void;
}

const DateTimeWheelPicker: React.FC<DateTimeWheelPickerProps> = ({
  title,
  value,
  onConfirm,
  onCancel,
}) => {
  const init = useMemo(() => parseInitial(value), [value]);
  const [year, setYear] = useState(init.year);
  const [month, setMonth] = useState(init.month);
  const [day, setDay] = useState(init.day);
  const [hour, setHour] = useState(init.hour);
  const [minute, setMinute] = useState(init.minute);

  // 外部 value 变化时同步各滚轮
  useEffect(() => {
    setYear(init.year);
    setMonth(init.month);
    setDay(init.day);
    setHour(init.hour);
    setMinute(init.minute);
  }, [init]);

  // 上海时区语义下的自然月天数 (用 UTC 构造避免本地时区干扰)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = useMemo(() => makeDays(daysInMonth), [daysInMonth]);
  const effectiveDay = Math.min(day, daysInMonth);
  const stopEventPropagation = useCallback((event: { stopPropagation: () => void }) => {
    event.stopPropagation();
  }, []);

  const handleConfirm = () => {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(effectiveDay).padStart(2, '0')}`;
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    // 直接输出 +08:00 偏移格式,时间按 Asia/Shanghai 语义
    onConfirm(`${date}T${hh}:${mm}:00+08:00`);
  };

  return (
    <div className="dt-wheel">
      <div className="dt-wheel-header">
        <button type="button" className="dt-wheel-btn dt-wheel-cancel" onClick={onCancel}>
          取消
        </button>
        <span className="dt-wheel-title">{title}</span>
        <button type="button" className="dt-wheel-btn dt-wheel-confirm" onClick={handleConfirm}>
          确定
        </button>
      </div>

      <div
        className="dt-wheel-body"
        onPointerDownCapture={stopEventPropagation}
        onPointerMoveCapture={stopEventPropagation}
        onTouchStartCapture={stopEventPropagation}
        onTouchMoveCapture={stopEventPropagation}
      >
        {/* Highlight bar */}
        <div className="dt-wheel-highlight" style={{ height: ITEM_H, top: PAD }} />
        {/* Gradient masks */}
        <div className="dt-wheel-mask dt-wheel-mask-top" style={{ height: PAD }} />
        <div className="dt-wheel-mask dt-wheel-mask-bottom" style={{ height: PAD }} />

        <WheelColumn items={YEARS} selected={year} onChange={setYear} />
        <WheelColumn items={MONTHS} selected={month} onChange={setMonth} />
        <WheelColumn items={days} selected={effectiveDay} onChange={setDay} />
        <WheelColumn items={HOURS} selected={hour} onChange={setHour} />
        <WheelColumn items={MINUTES} selected={minute} onChange={setMinute} />
      </div>
    </div>
  );
};

export default DateTimeWheelPicker;
