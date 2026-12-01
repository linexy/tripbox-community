import { Router } from 'express';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { secureTokenEquals } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { buildCalendarFeed } from '../services/calendarService.js';

export const icalRouter = Router();

icalRouter.get(
  '/:token',
  asyncHandler(async (req, res) => {
    // 未配置 ICAL_TOKEN（生产环境）时明确禁用 iCal 订阅
    if (!config.icalToken) {
      throw new HttpError(404, '日历订阅功能未启用');
    }

    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    if (!token || !secureTokenEquals(token, config.icalToken)) {
      throw new HttpError(401, '日历订阅令牌无效');
    }

    const content = buildCalendarFeed();
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', 'inline; filename="tripbox.ics"');
    res.send(content);
  }),
);
