import { readRailOrders, type TrainStopTimeResponse } from '@tripbox/shared';
import { HttpError } from '../errors.js';
import { requestRail12306Json } from './rail12306ClientService.js';
import { isRail12306SessionAuthenticated } from './rail12306SessionService.js';
import { proxyTrainStopTime } from './proxyService.js';

export function import12306Orders(options: Parameters<typeof readRailOrders>[2] & { sessionId: string }) {
  if (!isRail12306SessionAuthenticated(options.sessionId)) {
    throw new HttpError(401, '12306 登录会话尚未完成短信验证，请重新发送验证码后再试');
  }
  return readRailOrders(
    (path, init) => requestRail12306Json(options.sessionId, path, init),
    (query) => proxyTrainStopTime(query) as Promise<TrainStopTimeResponse>,
    options,
  );
}
