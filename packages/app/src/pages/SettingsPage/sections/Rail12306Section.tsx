import {
  IonButton,
  IonInput,
  IonItem,
  IonLabel,
} from '@ionic/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { readUserSettings, saveUserSettings } from '../../../db/repositories/settingsRepo';
import { SettingsBlock, SettingsFeedback } from '../components';
import { useRail12306Session } from '../useRail12306Session';

function formatTravelDate(value: string | null | undefined) {
  if (!value) {
    return '日期待补全';
  }

  return new Date(value).toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
}

const Rail12306Section: React.FC = () => {
  const settings = useLiveQuery(() => readUserSettings(), []);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [importPassengerName, setImportPassengerName] = useState('');
  const [savingPassengerName, setSavingPassengerName] = useState(false);

  const {
    smsCode,
    setSmsCode,
    sessionAuthenticated,
    hasPendingSession,
    checkingSession,
    loadingOrders,
    orders,
    syncing,
    sendingSms,
    requestSmsCode,
    syncOrders,
  } = useRail12306Session({ setMessage, setError });

  useEffect(() => {
    if (!settings) return;
    setImportPassengerName(settings.import12306PassengerName ?? '');
  }, [settings]);

  const handleSavePassengerName = async () => {
    if (!settings) {
      return;
    }

    const nextName = importPassengerName.trim();
    const currentName = settings.import12306PassengerName ?? '';
    if (nextName === currentName) {
      return;
    }

    try {
      setSavingPassengerName(true);
      setError('');
      setMessage('');
      await saveUserSettings({
        import12306PassengerName: nextName || undefined,
      });
      setImportPassengerName(nextName);
      setMessage(nextName ? `已设置只导入乘客「${nextName}」的车票` : '已恢复导入全部乘客的车票');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存乘客姓名失败');
    } finally {
      setSavingPassengerName(false);
    }
  };

  return (
    <>
      <SettingsFeedback message={message} error={error} />
      <div className="settings-12306-primary">
        <div className="settings-12306-primary__actions">
          {sessionAuthenticated ? (
            <IonButton
              onClick={() => void syncOrders()}
              disabled={sendingSms || syncing || checkingSession}
            >
              {syncing ? '同步中...' : '同步订单'}
            </IonButton>
          ) : (
            <>
              <IonButton
                onClick={() => void (hasPendingSession ? syncOrders() : requestSmsCode())}
                disabled={sendingSms || syncing || checkingSession}
              >
                {hasPendingSession
                  ? (syncing ? '验证中...' : '验证登录')
                  : (sendingSms ? '发送中...' : '发送验证码')}
              </IonButton>

              {hasPendingSession && (
                <IonButton
                  fill="outline"
                  onClick={() => void requestSmsCode()}
                  disabled={sendingSms || syncing || checkingSession}
                >
                  {sendingSms ? '发送中...' : '重新发送验证码'}
                </IonButton>
              )}
            </>
          )}
        </div>

        {hasPendingSession && (
          <>
            <IonItem lines="none" className="settings-12306-primary__code">
              <IonLabel position="stacked">短信验证码</IonLabel>
              <IonInput
                type="text"
                inputMode="numeric"
                value={smsCode}
                placeholder="输入收到的验证码"
                onIonInput={(event) => setSmsCode(event.detail.value ?? '')}
              />
            </IonItem>
            <div className="settings-12306-primary__hint">
              验证码失效后可以直接点“重新发送验证码”，不需要等当前登录会话先过期。
            </div>
          </>
        )}
      </div>

      <SettingsBlock title="导入设置" description="设置乘客姓名后，只导入该乘客的车票。">
        <IonItem lines="none">
          <IonLabel position="stacked">乘客姓名（留空则导入全部乘客）</IonLabel>
          <IonInput
            type="text"
            value={importPassengerName}
            placeholder="例如：张三"
            disabled={savingPassengerName}
            onIonInput={(event) => setImportPassengerName(event.detail.value ?? '')}
            onIonBlur={() => void handleSavePassengerName()}
          />
        </IonItem>
      </SettingsBlock>

      <SettingsBlock title="12306 订单详情">
        {!sessionAuthenticated && (
          <div className="settings-note-card">
            登录 12306 后，这里会展示近 30 天订单，包含乘车日期、车次、区间和座位号。
          </div>
        )}

        {sessionAuthenticated && loadingOrders && (
          <div className="settings-note-card">正在加载近 30 天订单...</div>
        )}

        {sessionAuthenticated && !loadingOrders && orders.length === 0 && (
          <div className="settings-note-card">近 30 天没有查询到可同步订单。</div>
        )}

        {sessionAuthenticated && !loadingOrders && orders.length > 0 && (
          <div className="settings-order-list">
            {orders.map((order, index) => (
              <div
                className="settings-order-card"
                key={`${order.orderNumber}-${order.trainNumber}-${order.departureTime ?? order.orderDate ?? 'unknown'}-${order.coachNumber ?? ''}-${order.seatNumber ?? ''}-${index}`}
              >
                <div className="settings-order-card__date">{formatTravelDate(order.departureTime)}</div>
                <div className="settings-order-card__main">
                  <div className="settings-order-card__row">
                    <strong>{order.trainNumber}</strong>
                    <span>{order.seatTypeName || '座席待补全'}</span>
                  </div>
                  <div className="settings-order-card__route">
                    {order.departureStation} - {order.arrivalStation}
                  </div>
                  <div className="settings-order-card__meta">
                    <span>座位：{order.seatNumber || order.coachNumber || '待分配'}</span>
                    <span>订单号：{order.orderNumber}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsBlock>
    </>
  );
};

export default Rail12306Section;
