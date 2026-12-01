import { HttpError } from '../errors.js';
import { sendPushToAllDevices } from './pushDeliveryService.js';
import { saleReminderService, type SaleReminderRecord } from './saleReminderService.js';

const PROCESS_INTERVAL_MS = 15_000;
const BEIJING_TIME_ZONE = 'Asia/Shanghai';
const RETRY_BASE_DELAY_MS = 15_000;
const RETRY_MAX_DELAY_MS = 30 * 60 * 1000;
const MAX_RETRY_ATTEMPTS = 20;

interface RetryState {
  attempts: number;
  nextAttemptAt: number;
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let processing = false;

// 内存中的失败重试指数退避状态。
const retryStates = new Map<string, RetryState>();

const beijingMonthDayFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: BEIJING_TIME_ZONE,
  month: '2-digit',
  day: '2-digit',
});

function formatDateLabel(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00+08:00`);
  return beijingMonthDayFormatter.format(date);
}

function buildPushPayload(reminder: SaleReminderRecord) {
  const stationName = reminder.departureStation.trim();
  const stationLabel = stationName.endsWith('站') ? stationName : `${stationName}站`;
  return {
    title: '抢票提醒',
    body: `${stationLabel} ${formatDateLabel(reminder.departureDate)} 的车票开售啦！`,
    url: '/settings/reminders',
    tag: `sale-reminder-${reminder.id}`,
  };
}

export function clearSaleReminderRetryState(reminderId: string) {
  retryStates.delete(reminderId);
}

function recordFailure(reminderId: string, now: number) {
  const previous = retryStates.get(reminderId);
  const attempts = (previous?.attempts ?? 0) + 1;
  const delay = Math.min(RETRY_BASE_DELAY_MS * 2 ** attempts, RETRY_MAX_DELAY_MS);
  retryStates.set(reminderId, {
    attempts,
    nextAttemptAt: now + delay,
  });

  return attempts;
}

async function processDueSaleReminders() {
  if (processing) {
    return;
  }

  processing = true;

  try {
    const now = Date.now();
    const reminders = saleReminderService.listDue()
      .filter((reminder) => {
        const retryState = retryStates.get(reminder.id);
        return !retryState || now >= retryState.nextAttemptAt;
      });

    for (const reminder of reminders) {
      try {
        await sendPushToAllDevices(buildPushPayload(reminder));
        saleReminderService.markNotified(reminder.id);
        retryStates.delete(reminder.id);
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) {
          console.warn('抢票提醒未能发送推送（当前无可用订阅），已按到期处理:', reminder.id, error.message);
          saleReminderService.markNotified(reminder.id);
          retryStates.delete(reminder.id);
          continue;
        }

        const attempts = recordFailure(reminder.id, Date.now());
        if (attempts >= MAX_RETRY_ATTEMPTS) {
          console.error(`抢票提醒连续失败 ${attempts} 次，放弃重试并标记为已提醒:`, reminder.id, error);
          saleReminderService.markNotified(reminder.id);
          retryStates.delete(reminder.id);
          continue;
        }

        console.error(`抢票提醒推送失败，稍后按退避重试（第 ${attempts} 次失败）:`, reminder.id, error);
      }
    }
  } catch (error) {
    console.error('处理抢票提醒时发生未预期错误:', error);
  } finally {
    processing = false;
  }
}

export function startSaleReminderScheduler() {
  if (schedulerTimer) {
    return;
  }

  void processDueSaleReminders();
  schedulerTimer = setInterval(() => {
    void processDueSaleReminders();
  }, PROCESS_INTERVAL_MS);
  schedulerTimer.unref?.();
}

export function stopSaleReminderScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
