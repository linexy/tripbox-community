import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BellRing,
  CalendarDays,
  Database,
  ScanLine,
  TrainFront,
} from 'lucide-react';
import { useState } from 'react';
import { useHistory, useParams } from 'react-router-dom';
import { readUserSettings } from '../../db/repositories/settingsRepo';
import { SettingsFeedback, SettingsMenuButton } from './components';
import Rail12306Section from './sections/Rail12306Section';
import SaleReminderSection from './sections/SaleReminderSection';
import { isAndroidNative } from '../../utils/platform';
import LocalConfigSection from './sections/LocalConfigSection';
import SyncSection from './sections/SyncSection';
import './SettingsPage.css';

declare const __APP_VERSION__: string;

const SETTINGS_SECTIONS = ['12306', 'data', 'reminders', 'rail-account', 'ocr'] as const;

type SettingsSection = typeof SETTINGS_SECTIONS[number];

function normalizeSection(section?: string): SettingsSection | null {
  if (!section) {
    return null;
  }

  return SETTINGS_SECTIONS.includes(section as SettingsSection) ? (section as SettingsSection) : null;
}

const SettingsPage: React.FC = () => {
  const history = useHistory();
  const params = useParams<{ section?: string }>();
  const activeSection = normalizeSection(params.section);

  const settings = useLiveQuery(() => readUserSettings(), []);

  const [error, setError] = useState('');

  // 日历订阅地址必须基于已保存的同步配置构造，未配置时不生成
  const savedServerUrl = settings?.serverUrl?.trim() ?? '';
  const savedAuthToken = settings?.authToken?.trim() ?? '';
  const effectiveIcalToken = settings?.icalToken?.trim() || savedAuthToken;
  const icalUrl = savedServerUrl && effectiveIcalToken
    ? `${savedServerUrl.replace(/\/+$/, '')}/api/v1/ical/${encodeURIComponent(effectiveIcalToken)}`
    : '';
  const calendarSubscriptionUrl = icalUrl
    ? `webcal://${icalUrl.replace(/^https?:\/\//, '')}`
    : '';

  const pageTitle = '设置';

  const handleOpenCalendarSubscription = () => {
    if (!calendarSubscriptionUrl) {
      setError('请先配置同步服务器，并确保服务端已设置日历订阅令牌或同步 Token');
      return;
    }

    setError('');
    window.location.href = calendarSubscriptionUrl;
  };

  const renderRoot = () => (
    <div className="settings-home">
      <SettingsFeedback message="" error={error} />

      <div className="settings-menu-card">
        <SettingsMenuButton
          icon={TrainFront}
          title="关联 12306 账号"
          onClick={() => history.push('/settings/12306')}
        />

        {isAndroidNative() && (
          <SettingsMenuButton icon={ScanLine} title="截图 OCR" onClick={() => history.push('/settings/ocr')} />
        )}

        <SettingsMenuButton
          icon={Database}
          title="数据管理"
          onClick={() => history.push('/settings/data')}
        />

        <SettingsMenuButton
          icon={CalendarDays}
          title="日历订阅"
          onClick={handleOpenCalendarSubscription}
        />

        <SettingsMenuButton
          icon={BellRing}
          title="提醒设置"
          onClick={() => history.push('/settings/reminders')}
        />
      </div>

      <div className="settings-version">版本号 v{__APP_VERSION__}</div>
    </div>
  );

  const renderContent = () => {
    if (!activeSection) {
      return renderRoot();
    }

    if (activeSection === '12306') {
      return <>
        {isAndroidNative() && <SettingsMenuButton icon={TrainFront} title="本机 12306 账号" onClick={() => history.push('/settings/rail-account')} />}
        <Rail12306Section />
      </>;
    }

    if (activeSection === 'rail-account' || activeSection === 'ocr') {
      return isAndroidNative()
        ? <LocalConfigSection key={activeSection} kind={activeSection === 'ocr' ? 'ocr' : 'rail'} />
        : renderRoot();
    }

    if (activeSection === 'data') {
      return <SyncSection />;
    }

    return <SaleReminderSection />;
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          {activeSection && (
            <IonButtons slot="start">
              <IonButton onClick={() => history.replace(activeSection === 'rail-account' ? '/settings/12306' : '/settings')}>返回</IonButton>
            </IonButtons>
          )}
          <IonTitle>{pageTitle}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent fullscreen className="settings-page">
        {!activeSection && (
          <IonHeader collapse="condense">
            <IonToolbar>
              <IonTitle size="large">设置</IonTitle>
            </IonToolbar>
          </IonHeader>
        )}

        <div className="settings-shell">
          {renderContent()}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default SettingsPage;
