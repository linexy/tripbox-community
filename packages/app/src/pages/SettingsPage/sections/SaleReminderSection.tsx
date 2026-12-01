import {
  IonDatetime,
  IonModal,
  IonToggle,
} from '@ionic/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, ChevronRight, PencilLine, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { UserSettings } from '@tripbox/shared';
import { getCurrentDateKeyCN } from '@tripbox/shared';
import { readUserSettings, saveUserSettings } from '../../../db/repositories/settingsRepo';
import {
  checkNotificationPermissionState,
  getNotificationPermissionState,
  requestNotificationPermission,
  type NotificationPermissionState,
} from '../../../services/notificationService';
import { ensurePushSubscription, unsubscribePush } from '../../../services/pushService';
import {
  createSaleReminder,
  deleteSaleReminder,
  listSaleReminders,
  type SaleReminderItem,
  updateSaleReminder,
} from '../../../services/saleReminderService';
import { SettingsBlock, SettingsFeedback } from '../components';

const BEIJING_TIME_ZONE = 'Asia/Shanghai';
const ADVANCE_SALE_OFFSET_DAYS = 14;

const reminderDatePartsFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: BEIJING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getReminderDateParts(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00+08:00`);
  const parts = reminderDatePartsFormatter.formatToParts(date);

  return {
    year: parts.find((part) => part.type === 'year')?.value ?? '1970',
    month: parts.find((part) => part.type === 'month')?.value ?? '01',
    day: parts.find((part) => part.type === 'day')?.value ?? '01',
  };
}

function formatReminderMonthDay(dateKey: string) {
  const { month, day } = getReminderDateParts(dateKey);
  return `${month}月${day}日`;
}

function formatReminderFullDate(dateKey: string) {
  const { year, month, day } = getReminderDateParts(dateKey);
  return `${year}年${month}月${day}日`;
}

function formatSaleReminderDateTime(dateKey: string, timeValue: string) {
  const date = new Date(`${dateKey}T${timeValue}:00+08:00`);
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: BEIJING_TIME_ZONE,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(date);

  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  const day = parts.find((part) => part.type === 'day')?.value ?? '01';
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? '周一';

  return `${month}月${day}日 ${hour}:${minute} ${weekday}`;
}

function getDateParts(dateKey: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) {
    throw new Error('日期格式无效');
  }

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function shiftDateKey(dateKey: string, offsetDays: number) {
  const { year, month, day } = getDateParts(dateKey);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  utcDate.setUTCDate(utcDate.getUTCDate() + offsetDays);

  const nextYear = utcDate.getUTCFullYear();
  const nextMonth = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

function getDefaultReminderDepartureDate() {
  return shiftDateKey(getCurrentDateKeyCN(), ADVANCE_SALE_OFFSET_DAYS);
}

function normalizeReminderTimeInput(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) {
    return digits;
  }

  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

function isValidReminderTime(value: string) {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

const SaleReminderSection: React.FC = () => {
  const settings = useLiveQuery(() => readUserSettings(), []);

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [saleReminderModalOpen, setSaleReminderModalOpen] = useState(false);
  const [saleReminders, setSaleReminders] = useState<SaleReminderItem[]>([]);
  const [loadingSaleReminders, setLoadingSaleReminders] = useState(false);
  const [savingSaleReminder, setSavingSaleReminder] = useState(false);
  const [editingSaleReminderId, setEditingSaleReminderId] = useState<string | null>(null);
  const [deletingSaleReminderId, setDeletingSaleReminderId] = useState<string | null>(null);
  const [saleReminderDepartureDate, setSaleReminderDepartureDate] = useState(getDefaultReminderDepartureDate());
  const [saleReminderDatePickerOpen, setSaleReminderDatePickerOpen] = useState(false);
  const [saleReminderDepartureStation, setSaleReminderDepartureStation] = useState('');
  const [saleReminderTime, setSaleReminderTime] = useState('10:15');
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermissionState>(getNotificationPermissionState());
  const [savingNotifications, setSavingNotifications] = useState(false);
  const saleReminderDatetimeRef = useRef<HTMLIonDatetimeElement | null>(null);
  const saleReminderDatePickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const updatePermission = () => {
      void checkNotificationPermissionState()
        .then((nextState) => {
          if (!cancelled) {
            setNotificationPermission(nextState);
          }
        })
        .catch(() => undefined);
    };

    updatePermission();
    document.addEventListener('visibilitychange', updatePermission);
    window.addEventListener('focus', updatePermission);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', updatePermission);
      window.removeEventListener('focus', updatePermission);
    };
  }, []);

  useEffect(() => {
    if (!settings?.serverUrl || !settings?.authToken) {
      return;
    }

    let cancelled = false;
    void loadSaleReminderList(() => cancelled);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.authToken, settings?.serverUrl]);

  useEffect(() => {
    if (!saleReminderDatePickerOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }

      if (saleReminderDatePickerRef.current?.contains(target)) {
        return;
      }

      setSaleReminderDatePickerOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [saleReminderDatePickerOpen]);

  useEffect(() => {
    if (!saleReminderDatePickerOpen) {
      return;
    }

    const datetimeElement = saleReminderDatetimeRef.current;
    if (!datetimeElement) {
      return;
    }

    const applyCompactCalendarLayout = () => {
      const shadowRoot = datetimeElement.shadowRoot;
      if (!shadowRoot) {
        return;
      }

      shadowRoot.querySelectorAll<HTMLElement>('.datetime-calendar').forEach((element) => {
        element.style.flex = '0 0 auto';
        element.style.height = 'auto';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-body').forEach((element) => {
        element.style.flex = '0 0 auto';
        element.style.flexGrow = '0';
        element.style.height = 'auto';
        element.style.minHeight = '0';
        element.style.overflow = 'hidden';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-month').forEach((element) => {
        element.style.flex = '0 0 auto';
        element.style.justifyContent = 'flex-start';
        element.style.height = 'auto';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-day-wrapper').forEach((element) => {
        element.style.minHeight = '28px';
        element.style.height = '28px';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-day').forEach((element) => {
        element.style.width = '24px';
        element.style.height = '24px';
        element.style.fontSize = '14px';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-days-of-week .day-of-week').forEach((element) => {
        element.style.fontSize = '12px';
        element.style.lineHeight = '1';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-month-grid').forEach((element) => {
        element.style.alignContent = 'start';
        element.style.justifyContent = 'start';
        element.style.rowGap = '0';
        element.style.columnGap = '0';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-days-of-week').forEach((element) => {
        element.style.marginBottom = '2px';
      });

      shadowRoot.querySelectorAll<HTMLElement>('.calendar-action-buttons ion-button').forEach((element) => {
        element.style.fontSize = '14px';
      });
    };

    applyCompactCalendarLayout();

    const shadowRoot = datetimeElement.shadowRoot;
    if (!shadowRoot) {
      return;
    }

    const observer = new MutationObserver(() => {
      applyCompactCalendarLayout();
    });

    observer.observe(shadowRoot, {
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
    };
  }, [saleReminderDatePickerOpen, saleReminderDepartureDate]);

  const persistSettings = async (overrides: Partial<UserSettings> = {}) => {
    await saveUserSettings(overrides);
  };

  const handleToggleNotifications = async (enabled: boolean) => {
    try {
      setSavingNotifications(true);
      setError('');
      setMessage('');

      if (enabled) {
        const nextPermission = await requestNotificationPermission();
        setNotificationPermission(nextPermission);

        if (nextPermission !== 'granted') {
          await persistSettings({ notificationsEnabled: false });
          setMessage(
            nextPermission === 'denied'
              ? '系统通知权限已关闭，请到系统设置中手动开启'
              : '请在弹出的系统提示中允许通知权限',
          );
          return;
        }

        await persistSettings({ notificationsEnabled: true });
        let subscriptionReady = true;
        try {
          await ensurePushSubscription();
        } catch (subscriptionError) {
          subscriptionReady = false;
          console.error('启用通知后自动订阅推送失败:', subscriptionError);
        }
        setMessage(subscriptionReady ? '通知提醒已开启' : '通知提醒已开启，完成同步服务器配置后会自动接收推送');
        return;
      }

      await persistSettings({ notificationsEnabled: false });
      try {
        await unsubscribePush();
      } catch (unsubscribeError) {
        console.error('关闭通知后取消推送订阅失败:', unsubscribeError);
      }
      setMessage('通知提醒已关闭');
    } catch (notificationError) {
      setError(notificationError instanceof Error ? notificationError.message : '更新通知提醒失败');
    } finally {
      setSavingNotifications(false);
    }
  };

  const loadSaleReminderList = async (isCancelled?: () => boolean) => {
    try {
      setLoadingSaleReminders(true);
      const items = await listSaleReminders();
      if (isCancelled?.()) {
        return;
      }
      setSaleReminders(items);
    } catch (loadError) {
      if (isCancelled?.()) {
        return;
      }
      const messageText = loadError instanceof Error ? loadError.message : '加载抢票提醒失败';
      setError(messageText);
    } finally {
      if (!isCancelled?.()) {
        setLoadingSaleReminders(false);
      }
    }
  };

  const openCreateSaleReminderModal = () => {
    setEditingSaleReminderId(null);
    const defaultDepartureDate = getDefaultReminderDepartureDate();
    setSaleReminderDepartureDate(defaultDepartureDate);
    setSaleReminderDepartureStation('');
    setSaleReminderTime('10:15');
    setSaleReminderDatePickerOpen(false);
    setModalError('');
    setSaleReminderModalOpen(true);
  };

  const openEditSaleReminderModal = (item: SaleReminderItem) => {
    setEditingSaleReminderId(item.id);
    setSaleReminderDepartureDate(item.departureDate);
    setSaleReminderDepartureStation(item.departureStation);
    setSaleReminderTime(item.reminderTime);
    setSaleReminderDatePickerOpen(false);
    setModalError('');
    setSaleReminderModalOpen(true);
  };

  const handleSaveSaleReminder = async () => {
    if (!saleReminderDepartureDate) {
      setModalError('请选择出发日期');
      return;
    }

    if (!saleReminderDepartureStation.trim()) {
      setModalError('请输入出发车站');
      return;
    }

    if (!saleReminderTime) {
      setModalError('请选择提醒时间');
      return;
    }

    if (!isValidReminderTime(saleReminderTime)) {
      setModalError('请输入有效的提醒时间，例如 12:34');
      return;
    }

    try {
      setSavingSaleReminder(true);
      setModalError('');
      setError('');
      setMessage('');
      const payload = {
        departureDate: saleReminderDepartureDate,
        departureStation: saleReminderDepartureStation.trim(),
        reminderTime: saleReminderTime,
      };

      if (editingSaleReminderId) {
        await updateSaleReminder(editingSaleReminderId, payload);
        setMessage('抢票提醒已更新');
      } else {
        await createSaleReminder(payload);
        setMessage('抢票提醒已添加');
      }

      setSaleReminderModalOpen(false);
      await loadSaleReminderList();
    } catch (saveError) {
      setModalError(saveError instanceof Error ? saveError.message : '保存抢票提醒失败');
    } finally {
      setSavingSaleReminder(false);
    }
  };

  const handleDeleteSaleReminder = async (id: string) => {
    try {
      setDeletingSaleReminderId(id);
      setModalError('');
      setError('');
      setMessage('');
      await deleteSaleReminder(id);
      setMessage('抢票提醒已删除');
      if (editingSaleReminderId === id) {
        setSaleReminderModalOpen(false);
      }
      await loadSaleReminderList();
    } catch (deleteError) {
      setModalError(deleteError instanceof Error ? deleteError.message : '删除抢票提醒失败');
    } finally {
      setDeletingSaleReminderId(null);
    }
  };

  const notificationsChecked = Boolean(settings?.notificationsEnabled) && notificationPermission === 'granted';

  return (
    <>
      <SettingsFeedback message={message} error={error} />
      <section className="settings-reminder-toggle-card">
        <span className="settings-reminder-toggle-card__title">通知提醒</span>
        <IonToggle
          checked={notificationsChecked}
          disabled={savingNotifications || notificationPermission === 'unsupported'}
          onIonChange={(event) => {
            if (event.detail.checked === notificationsChecked) {
              return;
            }
            void handleToggleNotifications(event.detail.checked);
          }}
        />
      </section>

      <SettingsBlock title="抢票提醒" description="根据出发日期自动换算起售日期，只需设置出发车站和提醒时间。">
        <div className="settings-sale-list">
          {loadingSaleReminders && (
            <div className="settings-note-card">正在加载抢票提醒...</div>
          )}

          {!loadingSaleReminders && saleReminders.length === 0 && (
            <div className="settings-note-card">还没有抢票提醒，添加后会在起售时间自动发送通知并自动清除。</div>
          )}

          {!loadingSaleReminders && saleReminders.map((item) => (
            <div className="settings-sale-card" key={item.id}>
              <div className="settings-sale-card__main">
                <div className="settings-sale-card__title">
                  {formatReminderMonthDay(item.departureDate)} {item.departureStation}出发
                </div>
                <div className="settings-sale-card__meta">
                  起售：{formatSaleReminderDateTime(item.saleDate, item.reminderTime)}
                </div>
              </div>
              <button
                className="settings-sale-card__action"
                type="button"
                onClick={() => openEditSaleReminderModal(item)}
                aria-label="编辑抢票提醒"
              >
                <PencilLine size={18} />
              </button>
            </div>
          ))}
        </div>

        <button className="settings-sale-add" type="button" onClick={openCreateSaleReminderModal}>
          <Plus size={18} />
          <span>添加提醒</span>
        </button>

        {!settings?.serverUrl?.trim() || !settings?.authToken?.trim() ? (
          <div className="settings-note-card">
            抢票提醒依赖同步服务器与认证 Token，请先在“数据同步设置”中完成配置。
          </div>
        ) : null}
      </SettingsBlock>

      <IonModal
        isOpen={saleReminderModalOpen}
        canDismiss={!savingSaleReminder && !deletingSaleReminderId}
        initialBreakpoint={0.76}
        breakpoints={[0, 0.76, 0.92]}
        className="settings-sale-modal-sheet"
        onDidDismiss={() => {
          setSaleReminderModalOpen(false);
          setSaleReminderDatePickerOpen(false);
          setModalError('');
        }}
      >
        <div className="settings-sale-modal">
            <div className="settings-sale-modal__shell">
              <div className="settings-sale-modal__header">
                <button
                  className="settings-sale-modal__icon-button"
                  type="button"
                  onClick={() => setSaleReminderModalOpen(false)}
                  disabled={savingSaleReminder || Boolean(deletingSaleReminderId)}
                  aria-label="关闭"
                >
                  <X size={28} />
                </button>
                <h2>抢票提醒</h2>
                <button
                  className="settings-sale-modal__icon-button settings-sale-modal__icon-button--confirm"
                  type="button"
                  onClick={() => void handleSaveSaleReminder()}
                  disabled={savingSaleReminder || Boolean(deletingSaleReminderId)}
                  aria-label="保存"
                >
                  <Check size={28} />
                </button>
              </div>

              <SettingsFeedback message="" error={modalError} />

              <div className="settings-sale-modal__card">
                <div
                  ref={saleReminderDatePickerRef}
                  className={`settings-sale-modal__date-field ${saleReminderDatePickerOpen ? 'expanded' : ''}`}
                >
                  <div className="settings-sale-modal__row">
                    <span className="settings-sale-modal__label">出发日期：</span>
                    <button
                      className="settings-sale-modal__picker-button"
                      type="button"
                      onClick={() => {
                        setSaleReminderDatePickerOpen((current) => !current);
                      }}
                      aria-label="选择出发日期"
                    >
                      <span>{formatReminderFullDate(saleReminderDepartureDate)}</span>
                      <ChevronRight
                        className={saleReminderDatePickerOpen ? 'settings-sale-modal__picker-chevron expanded' : 'settings-sale-modal__picker-chevron'}
                        size={18}
                      />
                    </button>
                  </div>

                  {saleReminderDatePickerOpen && (
                    <div className="settings-sale-modal__calendar-popover">
                      <IonDatetime
                        ref={saleReminderDatetimeRef}
                        presentation="date"
                        locale="zh-CN"
                        firstDayOfWeek={1}
                        showDefaultButtons={false}
                        value={`${saleReminderDepartureDate}T00:00:00`}
                        onIonChange={(event) => {
                          const nextValue = Array.isArray(event.detail.value)
                            ? event.detail.value[0]
                            : event.detail.value;
                          if (typeof nextValue === 'string' && nextValue.length >= 10) {
                            setSaleReminderDepartureDate(nextValue.slice(0, 10));
                            setSaleReminderDatePickerOpen(false);
                          }
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="settings-sale-modal__row settings-sale-modal__row--inline">
                  <div className="settings-sale-modal__inline-field">
                    <span className="settings-sale-modal__label settings-sale-modal__label--inline">车站：</span>
                    <input
                      className="settings-sale-modal__text-input"
                      type="text"
                      value={saleReminderDepartureStation}
                      placeholder="手动输入"
                      onChange={(event) => setSaleReminderDepartureStation(event.target.value)}
                    />
                  </div>

                  <div className="settings-sale-modal__inline-field settings-sale-modal__inline-field--time">
                    <span className="settings-sale-modal__label settings-sale-modal__label--inline">时间：</span>
                    <input
                      className="settings-sale-modal__time-input"
                      type="text"
                      inputMode="numeric"
                      value={saleReminderTime}
                      placeholder="12:34"
                      aria-label="提醒时间"
                      onChange={(event) => {
                        setSaleReminderTime(normalizeReminderTimeInput(event.target.value));
                      }}
                    />
                  </div>
                </div>
              </div>

              {editingSaleReminderId && (
                <button
                  className="settings-sale-modal__delete"
                  type="button"
                  onClick={() => void handleDeleteSaleReminder(editingSaleReminderId)}
                  disabled={deletingSaleReminderId === editingSaleReminderId || savingSaleReminder}
                >
                  {deletingSaleReminderId === editingSaleReminderId ? '删除中...' : '删除该提醒'}
                </button>
              )}
            </div>
        </div>
      </IonModal>
    </>
  );
};

export default SaleReminderSection;
