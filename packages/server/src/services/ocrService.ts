import {
  type AutoTicketOcrResult,
  type FlightCabinClass,
  type FlightTicketOcrDraft,
  type FlightTicketOcrResult,
  type TrainSeatType,
  type TrainTicketOcrDraft,
  type TrainTicketOcrResult,
} from '@tripbox/shared';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

export type {
  FlightTicketOcrDraft,
  FlightTicketOcrResult,
  TrainTicketOcrDraft,
  TrainTicketOcrResult,
};

interface OcrParsedTrainTicketPayload {
  orderNo?: string;
  departureStation?: string;
  arrivalStation?: string;
  departureTime?: string;
  arrivalTime?: string;
  trainNo?: string;
  seatNo?: string;
  carNo?: string;
  seatType?: string;
  price?: string;
}

interface OcrParsedFlightTicketPayload {
  flightNo?: string;
  airline?: string;
  departureAirport?: string;
  arrivalAirport?: string;
  departureCity?: string;
  arrivalCity?: string;
  departureTime?: string;
  arrivalTime?: string;
  cabinClass?: string;
  seatNo?: string;
  flightType?: string;
  tailNumber?: string;
  departureTerminal?: string;
  arrivalTerminal?: string;
  price?: string;
  bookingReference?: string;
}

interface OcrParsedAutoTicketPayload
  extends OcrParsedTrainTicketPayload,
    OcrParsedFlightTicketPayload {
  ticketType?: string;
}

function normalizeOptionalText(value: unknown) {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized || null;
}

function normalizeStationName(value: string | null) {
  if (!value) {
    return undefined;
  }

  const normalized = value.replace(/\s+/g, '').replace(/站$/u, '');
  return normalized || undefined;
}

function normalizeCoachNumber(value: string | null) {
  if (!value) {
    return null;
  }

  return value.replace(/[车厢]$/u, '').trim() || null;
}

function normalizeSeatNumber(value: string | null) {
  if (!value) {
    return null;
  }

  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  if (normalized.includes('无座')) {
    return '无座';
  }

  return normalized.replace(/号$/u, '').trim() || null;
}

function normalizePriceToFen(value: string | null) {
  if (!value) {
    return null;
  }

  const numeric = Number(value.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(numeric)) {
    return null;
  }

  return Math.round(numeric * 100);
}

function normalizeDateTime(value: string | null) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const match = /^(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})[日\sT]*(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) {
    return null;
  }

  const [, year, month, day, hour, minute] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute}:00+08:00`;
}

function normalizeSeatType(value: string | null): TrainSeatType {
  if (!value) {
    return '其他';
  }

  const normalized = value.replace(/\s+/g, '').trim();
  return normalized || '其他';
}

function parseCompositeSeatText(value: string | null) {
  if (!value) {
    return null;
  }

  const normalized = value.replace(/\s+/g, '');
  const match = /^(.*?)(\d{1,2})车(.*)$/u.exec(normalized);
  if (!match) {
    return null;
  }

  const [, seatTypeText, coachNumberText, seatNumberText] = match;
  return {
    seatTypeText: seatTypeText || null,
    coachNumberText: coachNumberText || null,
    seatNumberText: seatNumberText || null,
  };
}

function normalizeCabinClass(value: string | null): FlightCabinClass {
  if (!value) {
    return '经济舱';
  }

  const normalized = value.replace(/\s+/g, '').trim();
  return normalized || '经济舱';
}

function normalizeFlightText(value: string | null) {
  if (!value) {
    return undefined;
  }

  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized || undefined;
}

function normalizeFlightNumber(value: string | null) {
  return normalizeFlightText(value)?.replace(/\s+/g, '').toUpperCase();
}

function normalizeTailNumber(value: string | null) {
  return normalizeFlightText(value)?.replace(/\s+/g, '').toUpperCase() ?? null;
}

function normalizeBookingReference(value: string | null) {
  return normalizeFlightText(value)?.replace(/\s+/g, '').toUpperCase() ?? null;
}

function normalizeTerminal(value: string | null) {
  const normalized = normalizeFlightText(value);
  if (!normalized) {
    return null;
  }

  return normalized.toUpperCase().replace(/TERMINAL\s*/iu, 'T');
}

function guessCityFromAirport(airport: string | null) {
  if (!airport) {
    return undefined;
  }

  const normalized = airport.replace(/\s+/g, '');
  const match = normalized.match(/^(.+?)(?:大兴|首都|浦东|虹桥|白云|宝安|双流|天府|咸阳|龙嘉|禄口|观音|两江|黄花|胶东|周水子|高崎|美兰|凤凰|机场|国际机场)/u);
  if (match?.[1]) {
    return match[1];
  }

  return undefined;
}

function resolveTrainSeatInfo(
  seatTypeRaw: string | null,
  seatNoRaw: string | null,
  carNoRaw: string | null,
) {
  const composite =
    parseCompositeSeatText(seatTypeRaw) ??
    parseCompositeSeatText(seatNoRaw);

  const resolvedSeatTypeText = composite?.seatTypeText ?? seatTypeRaw;
  const resolvedCoachNumber = normalizeCoachNumber(composite?.coachNumberText ?? carNoRaw);
  const resolvedSeatNumberRaw = composite?.seatNumberText ?? seatNoRaw;
  const normalizedSeatType = normalizeSeatType(resolvedSeatTypeText);
  const normalizedSeatNumber = normalizeSeatNumber(resolvedSeatNumberRaw);
  const isNoSeatNumber = normalizedSeatNumber === '无座';
  const resolvedSeatType = normalizedSeatType === '其他' && isNoSeatNumber
    ? '无座'
    : normalizedSeatType;

  return {
    seatType: resolvedSeatType,
    coachNumber: resolvedCoachNumber,
    seatNumber: isNoSeatNumber ? '无座' : normalizedSeatNumber,
  };
}

function buildTrainPrompt(image: string) {
  const imageUrl = image.startsWith('data:') ? image : `data:image/jpeg;base64,${image}`;
  return [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `请识别这张中国火车票图片，并严格返回 JSON 对象，不要输出 markdown。
字段要求：
- orderNo: 订单号，没有则返回空字符串
- departureStation: 出发站
- arrivalStation: 到达站
- departureTime: 出发时间，格式 YYYY-MM-DD HH:mm
- arrivalTime: 到达时间，格式 YYYY-MM-DD HH:mm，没有则返回空字符串
- trainNo: 车次号
- seatNo: 座位号，不带“号”；如果票面显示“06车无座”这类内容，这个字段必须返回"无座"
- carNo: 车厢号
- seatType: 座位类型，必须返回票面原本的席别等级，例如商务座、一等座、二等座、硬座、硬卧；无座票也要保留原席别，不要返回"无座"
- price: 票价，只保留数字和小数点
如果无法识别，返回空字符串。`,
        },
        {
          type: 'image_url',
          image_url: {
            url: imageUrl,
          },
        },
      ],
    },
  ];
}

function buildFlightPrompt(image: string) {
  const imageUrl = image.startsWith('data:') ? image : `data:image/jpeg;base64,${image}`;
  return [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `请识别这张中国机票、登机牌或行程单图片，并严格返回 JSON 对象，不要输出 markdown。
字段要求：
- flightNo: 航班号，如 CA1234
- airline: 航空公司名称
- departureAirport: 出发机场
- arrivalAirport: 到达机场
- departureCity: 出发城市，没有则尽量从机场名推断
- arrivalCity: 到达城市，没有则尽量从机场名推断
- departureTime: 出发时间，格式 YYYY-MM-DD HH:mm
- arrivalTime: 到达时间，格式 YYYY-MM-DD HH:mm，没有则返回空字符串
- cabinClass: 舱位类型，必须返回票面原本的舱位文本，例如经济舱(Y)、经济舱(Z)、公务舱、头等舱；没有则返回空字符串
- seatNo: 座位号，没有则返回空字符串
- flightType: 机型，没有则返回空字符串
- tailNumber: 飞机注册号/机尾号，没有则返回空字符串
- departureTerminal: 出发航站楼，没有则返回空字符串
- arrivalTerminal: 到达航站楼，没有则返回空字符串
- price: 票价，只保留数字和小数点，没有则返回空字符串
- bookingReference: 预订编号/PNR，没有则返回空字符串
如果无法识别，返回空字符串。`,
        },
        {
          type: 'image_url',
          image_url: {
            url: imageUrl,
          },
        },
      ],
    },
  ];
}

function buildAutoPrompt(image: string) {
  const imageUrl = image.startsWith('data:') ? image : `data:image/jpeg;base64,${image}`;
  return [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `请判断这张截图或票据图片是“火车票”还是“飞机票/登机牌/机票行程单”，并严格返回单个 JSON 对象，不要输出 markdown。
首先输出分类字段：
- ticketType: 只能是 "train" 或 "flight"

如果 ticketType 为 "train"，请填写以下火车票字段：
- orderNo: 订单号，没有则返回空字符串
- departureStation: 出发站
- arrivalStation: 到达站
- departureTime: 出发时间，格式 YYYY-MM-DD HH:mm
- arrivalTime: 到达时间，格式 YYYY-MM-DD HH:mm，没有则返回空字符串
- trainNo: 车次号
- seatNo: 座位号，不带“号”；如果票面显示“06车无座”这类内容，这个字段必须返回"无座"
- carNo: 车厢号
- seatType: 座位类型，必须返回票面原本的席别等级，例如商务座、一等座、二等座、硬座、硬卧；无座票也要保留原席别，不要返回"无座"
- price: 票价，只保留数字和小数点

如果 ticketType 为 "flight"，请填写以下机票字段：
- flightNo: 航班号，如 CA1234
- airline: 航空公司名称
- departureAirport: 出发机场
- arrivalAirport: 到达机场
- departureCity: 出发城市，没有则尽量从机场名推断
- arrivalCity: 到达城市，没有则尽量从机场名推断
- departureTime: 出发时间，格式 YYYY-MM-DD HH:mm
- arrivalTime: 到达时间，格式 YYYY-MM-DD HH:mm，没有则返回空字符串
- cabinClass: 舱位类型，必须返回票面原本的舱位文本，例如经济舱(Y)、经济舱(Z)、公务舱、头等舱；没有则返回空字符串
- seatNo: 座位号，没有则返回空字符串
- flightType: 机型，没有则返回空字符串
- tailNumber: 飞机注册号/机尾号，没有则返回空字符串
- departureTerminal: 出发航站楼，没有则返回空字符串
- arrivalTerminal: 到达航站楼，没有则返回空字符串
- price: 票价，只保留数字和小数点，没有则返回空字符串
- bookingReference: 预订编号/PNR，没有则返回空字符串

如果某个字段无法识别，返回空字符串。`,
        },
        {
          type: 'image_url',
          image_url: {
            url: imageUrl,
          },
        },
      ],
    },
  ];
}

function stripJsonCodeFence(text: string) {
  return text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
}

async function requestOcrCompletion(messages: Array<{
  role: string;
  content: Array<{
    type: string;
    text?: string;
    image_url?: { url: string };
  }>;
}>) {
  if (!config.ocrApiUrl || !config.ocrApiKey) {
    throw new HttpError(503, 'OCR 服务未配置，请先设置 OCR_API_URL、OCR_API_KEY 和 OCR_MODEL');
  }

  const baseUrl = config.ocrApiUrl.replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.ocrApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: config.ocrModel,
      messages,
      temperature: 0,
    }),
    // 视觉 LLM 响应较慢，使用独立的较长超时。
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new HttpError(502, 'OCR 服务调用失败', {
      endpoint,
      model: config.ocrModel,
      status: response.status,
      message: message.slice(0, 1000),
    });
  }

  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new HttpError(502, 'OCR 服务未返回识别结果');
  }

  return content;
}

function toTrainDraft(parsed: OcrParsedTrainTicketPayload): TrainTicketOcrDraft {
  const departureStation = normalizeStationName(normalizeOptionalText(parsed.departureStation));
  const arrivalStation = normalizeStationName(normalizeOptionalText(parsed.arrivalStation));
  const departureTime = normalizeDateTime(normalizeOptionalText(parsed.departureTime));
  const arrivalTime = normalizeDateTime(normalizeOptionalText(parsed.arrivalTime));
  const trainNumber = normalizeOptionalText(parsed.trainNo)?.toUpperCase() ?? undefined;
  const seatInfo = resolveTrainSeatInfo(
    normalizeOptionalText(parsed.seatType),
    normalizeOptionalText(parsed.seatNo),
    normalizeOptionalText(parsed.carNo),
  );
  const orderNumber = normalizeOptionalText(parsed.orderNo);
  const ticketPrice = normalizePriceToFen(normalizeOptionalText(parsed.price));

  return {
    trainNumber,
    departureStation: departureStation ?? undefined,
    arrivalStation: arrivalStation ?? undefined,
    departureTime,
    arrivalTime,
    seatType: seatInfo.seatType,
    coachNumber: seatInfo.coachNumber,
    seatNumber: seatInfo.seatNumber,
    ticketPrice,
    orderNumber,
    source: 'ocr',
    tags: ['OCR'],
    notes: 'AI OCR 识别导入，请人工复核',
  };
}

function toFlightDraft(parsed: OcrParsedFlightTicketPayload): FlightTicketOcrDraft {
  const departureAirport = normalizeFlightText(normalizeOptionalText(parsed.departureAirport));
  const arrivalAirport = normalizeFlightText(normalizeOptionalText(parsed.arrivalAirport));
  const departureCity =
    normalizeFlightText(normalizeOptionalText(parsed.departureCity)) ??
    guessCityFromAirport(departureAirport ?? null);
  const arrivalCity =
    normalizeFlightText(normalizeOptionalText(parsed.arrivalCity)) ??
    guessCityFromAirport(arrivalAirport ?? null);

  return {
    flightNumber: normalizeFlightNumber(normalizeOptionalText(parsed.flightNo)),
    airline: normalizeFlightText(normalizeOptionalText(parsed.airline)),
    departureAirport,
    arrivalAirport,
    departureCity,
    arrivalCity,
    departureTime: normalizeDateTime(normalizeOptionalText(parsed.departureTime)) ?? undefined,
    arrivalTime: normalizeDateTime(normalizeOptionalText(parsed.arrivalTime)) ?? undefined,
    cabinClass: normalizeCabinClass(normalizeOptionalText(parsed.cabinClass)),
    seatNumber: normalizeSeatNumber(normalizeOptionalText(parsed.seatNo)),
    flightType: normalizeFlightText(normalizeOptionalText(parsed.flightType)) ?? null,
    tailNumber: normalizeTailNumber(normalizeOptionalText(parsed.tailNumber)),
    departureTerminal: normalizeTerminal(normalizeOptionalText(parsed.departureTerminal)),
    arrivalTerminal: normalizeTerminal(normalizeOptionalText(parsed.arrivalTerminal)),
    ticketPrice: normalizePriceToFen(normalizeOptionalText(parsed.price)),
    bookingReference: normalizeBookingReference(normalizeOptionalText(parsed.bookingReference)),
    source: 'ocr',
    tags: ['OCR'],
    notes: 'AI OCR 识别导入，请人工复核',
  };
}

function parseOcrJsonObject<T>(originalResponse: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonCodeFence(originalResponse));
  } catch (error) {
    throw new HttpError(502, 'OCR 返回结果无法解析为 JSON', {
      message: error instanceof Error ? error.message : 'unknown',
      originalResponse,
    });
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(502, 'OCR 返回结果不是有效的 JSON 对象', {
      originalResponse,
    });
  }

  return parsed as T;
}

class OcrService {
  async recognizeTrainTicket(image: string): Promise<TrainTicketOcrResult> {
    const originalResponse = await requestOcrCompletion(buildTrainPrompt(image));
    const parsed = parseOcrJsonObject<OcrParsedTrainTicketPayload>(originalResponse);

    return {
      draft: toTrainDraft(parsed),
      originalResponse,
    };
  }

  async recognizeFlightTicket(image: string): Promise<FlightTicketOcrResult> {
    const originalResponse = await requestOcrCompletion(buildFlightPrompt(image));
    const parsed = parseOcrJsonObject<OcrParsedFlightTicketPayload>(originalResponse);

    return {
      draft: toFlightDraft(parsed),
      originalResponse,
    };
  }

  async recognizeAutoTicket(image: string): Promise<AutoTicketOcrResult> {
    const originalResponse = await requestOcrCompletion(buildAutoPrompt(image));
    const parsed = parseOcrJsonObject<OcrParsedAutoTicketPayload>(originalResponse);

    const declaredType = normalizeOptionalText(parsed.ticketType)?.toLowerCase();
    const hasFlightIndicators = Boolean(
      normalizeOptionalText(parsed.flightNo)
      || normalizeOptionalText(parsed.departureAirport)
      || normalizeOptionalText(parsed.arrivalAirport)
      || normalizeOptionalText(parsed.airline),
    );
    const hasTrainNo = Boolean(normalizeOptionalText(parsed.trainNo));
    const ticketType = declaredType === 'flight' || (declaredType !== 'train' && hasFlightIndicators && !hasTrainNo)
      ? 'flight'
      : 'train';

    if (ticketType === 'flight') {
      return {
        ticketType: 'flight',
        draft: toFlightDraft(parsed),
        originalResponse,
      };
    }

    return {
      ticketType: 'train',
      draft: toTrainDraft(parsed),
      originalResponse,
    };
  }
}

export const ocrService = new OcrService();
