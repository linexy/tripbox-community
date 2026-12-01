import type {
  AutoTicketOcrResult,
  FlightTicketOcrDraft,
  FlightTicketOcrResult,
  TrainTicketOcrDraft,
  TrainTicketOcrResult,
} from '@tripbox/shared';
import { readApiErrorPayload, requireApiRequestBase } from './apiRequestBase';

export type {
  AutoTicketOcrResult,
  FlightTicketOcrDraft,
  FlightTicketOcrResult,
  TrainTicketOcrDraft,
  TrainTicketOcrResult,
};

interface OcrErrorInfo {
  message: string;
  detailMessage: string | null;
  rawDetailMessage: string | null;
  upstreamStatus: number | null;
}

interface CompressionOptions {
  aggressive?: boolean;
}

interface LoadedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

const DEFAULT_MAX_BYTES = 1_200_000;
const AGGRESSIVE_MAX_BYTES = 700_000;
const DEFAULT_MAX_DIMENSIONS = [1800, 1440, 1280];
const AGGRESSIVE_MAX_DIMENSIONS = [1280, 1024, 800];
const DEFAULT_QUALITIES = [0.9, 0.82, 0.74];
const AGGRESSIVE_QUALITIES = [0.78, 0.68, 0.58];

function normalizeUpstreamErrorMessage(message: string | null) {
  if (!message) {
    return null;
  }

  const normalized = message.trim().toLowerCase();
  if (normalized.includes('load failed')) {
    return '图片加载失败，请尝试先截图或换一张更清晰的图片后重试';
  }

  if (
    normalized.includes('image too large')
    || normalized.includes('payload too large')
    || normalized.includes('body too large')
  ) {
    return '图片过大，请尝试截图或压缩后重试';
  }

  return message;
}

async function readErrorInfo(response: Response, fallbackMessage: string): Promise<OcrErrorInfo> {
  const payload = await readApiErrorPayload<{
    message?: string;
    details?: {
      status?: number;
      message?: string;
      originalResponse?: string;
    };
  }>(response);
  const rawDetailMessage = payload?.details?.message ?? null;
  const detailMessage = normalizeUpstreamErrorMessage(rawDetailMessage);
  const upstreamStatus = typeof payload?.details?.status === 'number' ? payload.details.status : null;

  if (payload?.message) {
    const detailParts = [
      upstreamStatus != null ? `上游状态: ${upstreamStatus}` : null,
      detailMessage ? `上游信息: ${detailMessage}` : null,
    ].filter(Boolean);

    return {
      message: detailParts.length > 0
        ? `${payload.message}（${detailParts.join('；')}）`
        : payload.message,
      detailMessage,
      rawDetailMessage,
      upstreamStatus,
    };
  }

  return {
    message: fallbackMessage,
    detailMessage: null,
    rawDetailMessage: null,
    upstreamStatus: null,
  };
}

async function loadImageSource(file: File): Promise<LoadedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement below.
    }
  }

  const objectUrl = URL.createObjectURL(file);
  return await new Promise<LoadedImageSource>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve({
        source: image,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('图片解码失败，请先截图为 JPG 或 PNG 后再识别'));
    };
    image.src = objectUrl;
  });
}

function estimateDataUrlBytes(dataUrl: string) {
  const base64 = dataUrl.split(',')[1] ?? '';
  return Math.ceil(base64.length * 0.75);
}

function renderCompressedDataUrl(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
  quality: number,
) {
  const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('图片压缩失败');
  }

  context.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

async function compressImageToDataUrl(file: File, options: CompressionOptions = {}) {
  const dimensions = options.aggressive ? AGGRESSIVE_MAX_DIMENSIONS : DEFAULT_MAX_DIMENSIONS;
  const qualities = options.aggressive ? AGGRESSIVE_QUALITIES : DEFAULT_QUALITIES;
  const maxBytes = options.aggressive ? AGGRESSIVE_MAX_BYTES : DEFAULT_MAX_BYTES;
  const loaded = await loadImageSource(file);

  try {
    let fallbackDataUrl = '';

    for (const maxDimension of dimensions) {
      for (const quality of qualities) {
        const dataUrl = renderCompressedDataUrl(
          loaded.source,
          loaded.width,
          loaded.height,
          maxDimension,
          quality,
        );

        fallbackDataUrl = dataUrl;
        if (estimateDataUrlBytes(dataUrl) <= maxBytes) {
          return dataUrl;
        }
      }
    }

    if (fallbackDataUrl) {
      return fallbackDataUrl;
    }

    throw new Error('图片压缩失败');
  } finally {
    loaded.cleanup();
  }
}

function shouldRetryWithAggressiveCompression(errorInfo: OcrErrorInfo) {
  if (errorInfo.upstreamStatus === 413) {
    return true;
  }

  const normalized = errorInfo.rawDetailMessage?.trim().toLowerCase() ?? '';
  return (
    normalized.includes('load failed')
    || normalized.includes('image too large')
    || normalized.includes('payload too large')
    || normalized.includes('body too large')
  );
}

async function requestOcrResult<T>(path: string, file: File): Promise<T> {
  const { baseUrl, headers } = await requireApiRequestBase('/api/v1/ocr');
  let image = await compressImageToDataUrl(file);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(`${baseUrl}/${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ image }),
    });

    if (response.ok) {
      return await response.json() as T;
    }

    const errorInfo = await readErrorInfo(response, `OCR 识别失败: ${response.status}`);
    if (attempt === 0 && shouldRetryWithAggressiveCompression(errorInfo)) {
      image = await compressImageToDataUrl(file, { aggressive: true });
      continue;
    }

    throw new Error(errorInfo.message);
  }

  throw new Error('OCR 识别失败，请稍后重试');
}

export async function recognizeTrainTicketByImage(file: File): Promise<TrainTicketOcrResult> {
  return await requestOcrResult<TrainTicketOcrResult>('train', file);
}

export async function recognizeFlightTicketByImage(file: File): Promise<FlightTicketOcrResult> {
  return await requestOcrResult<FlightTicketOcrResult>('flight', file);
}

export async function recognizeAutoTicketByImage(file: File): Promise<AutoTicketOcrResult> {
  return await requestOcrResult<AutoTicketOcrResult>('auto', file);
}
