import { OcrService, type OcrMessages } from '@tripbox/shared';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

async function requestOcrCompletion(messages: OcrMessages) {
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

export const ocrService = new OcrService(requestOcrCompletion);
