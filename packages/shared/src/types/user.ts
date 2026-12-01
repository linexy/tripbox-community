/** 用户设置 (单例，每设备一份) */
export interface UserSettings {
  id: 'singleton';
  /** 同步服务器地址 */
  serverUrl: string | null;
  /** 同步认证 Token */
  authToken: string | null;
  /** 当前设备标识 (首次生成后固定) */
  deviceId: string;
  /** 是否启用自动同步 */
  autoSyncEnabled: boolean;
  /** 通知开关 */
  notificationsEnabled: boolean;
  /** 提前提醒时间 (分钟)，如 60 = 出发前1小时 */
  reminderBeforeMinutes: number;
  /** 主题 */
  theme: 'light' | 'dark' | 'system';
  /** iCal 日历订阅 Token */
  icalToken: string | null;
  /** 12306 同步开始日期，格式 yyyy-mm-dd */
  rail12306StartDate: string | null;
  /** 12306 同步结束日期，格式 yyyy-mm-dd */
  rail12306EndDate: string | null;
}

/** 用户设置默认值 */
export const DEFAULT_USER_SETTINGS: UserSettings = {
  id: 'singleton',
  serverUrl: null,
  authToken: null,
  deviceId: '',
  autoSyncEnabled: true,
  notificationsEnabled: false,
  reminderBeforeMinutes: 60,
  theme: 'system',
  icalToken: null,
  rail12306StartDate: null,
  rail12306EndDate: null,
};
