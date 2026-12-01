import { IonButton, IonInput, IonItem, IonLabel } from '@ionic/react';
import { useEffect, useState } from 'react';
import { localServices } from '../../../services/localServices';
import { SettingsBlock, SettingsFeedback } from '../components';
import { clearStoredRail12306Session } from '../useRail12306Session';

const fields = {
  rail: [
    { key: 'username', label: '12306 用户名' }, { key: 'password', label: '密码' }, { key: 'identity', label: '证件号码后四位' },
  ],
  ocr: [
    { key: 'endpoint', label: 'API 地址（如 https://example.org/v1）' }, { key: 'apiKey', label: 'API Key' }, { key: 'model', label: '视觉模型名称' },
  ],
};

export default function LocalConfigSection({ kind }: { kind: 'rail' | 'ocr' }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    localServices.getConfig({ name: kind }).then(data => {
      if (live) { setValues({ ...data }); setReady(true); }
    }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [kind]);

  async function save(clear: boolean) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (kind === 'rail') {
        const username = values.username?.trim();
        const password = values.password;
        const identity = values.identity?.trim();
        if (!clear && (!username || !password || !identity || !/^[0-9A-Za-z]{4}$/.test(identity))) {
          throw new Error('请填写用户名、密码和四位证件尾号');
        }
        await localServices.saveConfig({ name: 'rail', value: clear ? null : { username, password, identity } });
        clearStoredRail12306Session();
      } else {
        const endpoint = values.endpoint?.trim().replace(/\/+$/, '');
        const model = values.model?.trim();
        if (!clear) {
          let url: URL;
          try { url = new URL(endpoint); } catch { throw new Error('请输入完整的 API 地址'); }
          if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
            throw new Error('请填写 HTTP 或 HTTPS 接口地址，密钥请填在 API Key 栏');
          }
          if (!model) throw new Error('请填写视觉模型名称');
        }
        await localServices.saveConfig({ name: 'ocr', value: clear ? null : { endpoint, model, apiKey: values.apiKey?.trim() ?? '' } });
      }
      if (clear) setValues({});
      setMessage(clear ? '已清除本机配置' : '本机配置已保存');
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存本机配置失败');
    } finally { setBusy(false); }
  }

  return (
    <>
      <SettingsFeedback message={message} error={error} />
      <SettingsBlock title={kind === 'rail' ? '本机 12306 账号' : '本机截图 OCR'}
        description={kind === 'rail'
          ? '保存后，返回关联账号页发送短信验证码。手机直接向 12306 验证身份并读取订单。'
          : '截图将直接发送到此接口。请选择支持图片输入和 Chat Completions 的服务。'}>
        {fields[kind].map(({ key, label }) => (
          <IonItem key={key}>
            <IonLabel position="stacked">{label}</IonLabel>
            <IonInput value={values[key] ?? ''} disabled={!ready || busy}
              type={['password', 'apiKey', 'identity'].includes(key) ? 'password' : 'text'}
              autocomplete="off" autocapitalize="off" spellcheck={false}
              onIonInput={e => { const value = e.detail.value ?? ''; setValues(prev => ({ ...prev, [key]: value })); }} />
          </IonItem>
        ))}
        <IonButton disabled={!ready || busy} onClick={() => void save(false)}>保存</IonButton>
        <IonButton fill="clear" disabled={!ready || busy} onClick={() => void save(true)}>清除本机配置</IonButton>
      </SettingsBlock>
      <div className="settings-note-card">配置加密保存在这台手机上。清除后，如已设置同步服务器，此功能会使用服务器配置。</div>
    </>
  );
}
