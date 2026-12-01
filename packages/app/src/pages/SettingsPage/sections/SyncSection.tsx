import {
  IonAlert,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonModal,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Database, Download, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { UserSettings } from '@tripbox/shared';
import { readUserSettings, saveUserSettings } from '../../../db/repositories/settingsRepo';
import { useSyncState } from '../../../hooks/useSyncState';
import { runManualSync } from '../../../services/syncService';
import { exportBackup, importBackup } from '../../../services/importExportService';
import { SettingsBlock, SettingsFeedback, SettingsMenuButton } from '../components';

const SyncSection: React.FC = () => {
  const settings = useLiveQuery(() => readUserSettings(), []);
  const syncState = useSyncState();
  const syncConfigured = Boolean(settings?.serverUrl?.trim() && settings.authToken?.trim());

  const [serverUrl, setServerUrl] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [syncSettingsModalOpen, setSyncSettingsModalOpen] = useState(false);
  const [draftServerUrl, setDraftServerUrl] = useState('');
  const [draftAuthToken, setDraftAuthToken] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const syncSettingsModalRef = useRef<HTMLIonModalElement | null>(null);
  const syncSettingsContentRef = useRef<HTMLIonContentElement | null>(null);
  const syncServerFieldRef = useRef<HTMLDivElement | null>(null);
  const syncTokenFieldRef = useRef<HTMLDivElement | null>(null);
  const focusTimersRef = useRef<number[]>([]);

  useEffect(() => () => {
    focusTimersRef.current.forEach((id) => window.clearTimeout(id));
    focusTimersRef.current = [];
  }, []);

  useEffect(() => {
    if (!settings) return;
    setServerUrl(settings.serverUrl ?? '');
    setAuthToken(settings.authToken ?? '');
  }, [settings]);

  const persistSettings = async (overrides: Partial<UserSettings> = {}) => {
    await saveUserSettings(overrides);
  };

  const openSyncSettingsModal = () => {
    setError('');
    setDraftServerUrl(serverUrl);
    setDraftAuthToken(authToken);
    setSyncSettingsModalOpen(true);
  };

  const handleSaveSyncSettings = async () => {
    try {
      const nextServerUrl = draftServerUrl.trim();
      const nextAuthToken = draftAuthToken.trim();

      setSaving(true);
      setError('');
      setMessage('');
      if (Boolean(nextServerUrl) !== Boolean(nextAuthToken)) {
        throw new Error('请同时填写服务器地址和认证 Token，或同时留空');
      }
      await persistSettings({
        serverUrl: nextServerUrl || null,
        authToken: nextAuthToken || null,
      });
      setServerUrl(nextServerUrl);
      setAuthToken(nextAuthToken);
      setSyncSettingsModalOpen(false);
      setMessage('数据同步设置已保存');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存同步设置失败');
    } finally {
      setSaving(false);
    }
  };

  const focusSyncSettingsField = async (targetRef: RefObject<HTMLDivElement | null>) => {
    focusTimersRef.current.forEach((id) => window.clearTimeout(id));
    focusTimersRef.current = [];

    const modal = syncSettingsModalRef.current;
    if (modal?.setCurrentBreakpoint) {
      await modal.setCurrentBreakpoint(0.88);
    }

    const scrollTimer = window.setTimeout(() => {
      targetRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 180);

    const adjustTimer = window.setTimeout(async () => {
      const scrollElement = await syncSettingsContentRef.current?.getScrollElement();
      const fieldElement = targetRef.current;
      if (!scrollElement || !fieldElement) {
        return;
      }

      const scrollRect = scrollElement.getBoundingClientRect();
      const fieldRect = fieldElement.getBoundingClientRect();
      const nextTop = scrollElement.scrollTop + (fieldRect.top - scrollRect.top) - 24;
      scrollElement.scrollTo({
        top: Math.max(0, nextTop),
        behavior: 'smooth',
      });
    }, 280);

    focusTimersRef.current = [scrollTimer, adjustTimer];
  };

  const handleManualSync = async () => {
    try {
      setError('');
      setMessage('');
      const summary = await runManualSync();
      setMessage(`同步完成：推送 ${summary.pushed} 条，拉取 ${summary.pulled} 条，冲突 ${summary.conflicts} 条`);
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : '手动同步失败');
    }
  };

  const handleExport = async () => {
    try {
      setExporting(true);
      setError('');
      setMessage('');
      const result = await exportBackup();
      setMessage(`导出完成：火车票 ${result.summary.trainTickets} 张，飞机票 ${result.summary.flightTickets} 张`);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const handleSelectImport = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0] ?? null;
    setPendingImportFile(nextFile);
    event.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!pendingImportFile) {
      return;
    }

    try {
      setImporting(true);
      setError('');
      setMessage('');
      const result = await importBackup(pendingImportFile);
      setMessage(`导入完成：火车票 ${result.trainTickets} 张，飞机票 ${result.flightTickets} 张`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : '导入失败');
    } finally {
      setImporting(false);
      setPendingImportFile(null);
    }
  };

  return (
    <>
      <SettingsFeedback message={message} error={syncSettingsModalOpen ? '' : error} />
      <div className="settings-home">
        <div className="settings-menu-card">
          <SettingsMenuButton
            icon={Database}
            title="数据同步设置"
            onClick={openSyncSettingsModal}
          />

          <SettingsMenuButton
            icon={Database}
            title={syncState.phase === 'syncing' ? '手动同步中...' : '立即同步一次'}
            onClick={() => void handleManualSync()}
            disabled={syncState.phase === 'syncing' || !syncConfigured}
          />

          <SettingsMenuButton
            icon={Upload}
            title={importing ? '数据导入中...' : '数据导入'}
            onClick={handleSelectImport}
            disabled={importing}
          />

          <SettingsMenuButton
            icon={Download}
            title={exporting ? '数据导出中...' : '数据导出'}
            onClick={() => void handleExport()}
            disabled={exporting}
          />
        </div>

        <div className="settings-note-card">
          <div>同步状态：{
            !syncConfigured ? '仅保存在本机' :
            syncState.phase === 'success' ? '最近同步成功' :
            syncState.phase === 'syncing' ? '同步中' :
            syncState.phase === 'error' ? '同步失败' :
            syncState.phase === 'offline' ? '离线' : '未开始'
          }</div>
          {syncConfigured && syncState.lastSuccessAt && <div style={{ marginTop: 6 }}>上次成功：{new Date(syncState.lastSuccessAt).toLocaleString('zh-CN')}</div>}
          {syncConfigured && syncState.lastSummary && (
            <div style={{ marginTop: 6 }}>
              最近结果：推送 {syncState.lastSummary.pushed} / 拉取 {syncState.lastSummary.pulled} / 冲突 {syncState.lastSummary.conflicts}
            </div>
          )}
          {syncConfigured && syncState.lastError && <div style={{ marginTop: 6 }}>失败原因：{syncState.lastError}</div>}
        </div>

        <div className="settings-note-card">
          导入会覆盖当前本地车票数据；导出默认包含全部火车票和飞机票。
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={handleFileChange}
      />

      <IonAlert
        isOpen={pendingImportFile !== null}
        onDidDismiss={() => {
          if (!importing) {
            setPendingImportFile(null);
          }
        }}
        header="确认导入 CSV"
        message={pendingImportFile ? `将使用 ${pendingImportFile.name} 覆盖当前本地车票数据，是否继续？` : ''}
        buttons={[
          {
            text: '取消',
            role: 'cancel',
            handler: () => setPendingImportFile(null),
          },
          {
            text: importing ? '导入中...' : '继续导入',
            handler: () => {
              if (importing) {
                return false;
              }
              void handleConfirmImport();
              return false;
            },
          },
        ]}
      />

      <IonModal
        ref={syncSettingsModalRef}
        isOpen={syncSettingsModalOpen}
        canDismiss={!saving}
        initialBreakpoint={0.62}
        breakpoints={[0, 0.62, 0.88]}
        keyboardClose={false}
        onDidDismiss={() => {
          if (!saving) {
            setSyncSettingsModalOpen(false);
          }
        }}
      >
        <IonHeader>
          <IonToolbar>
            <IonButtons slot="start">
              <IonButton onClick={() => setSyncSettingsModalOpen(false)} disabled={saving}>
                取消
              </IonButton>
            </IonButtons>
            <IonTitle>数据同步设置</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => void handleSaveSyncSettings()} disabled={saving}>
                {saving ? '保存中...' : '保存'}
              </IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>

        <IonContent ref={syncSettingsContentRef} className="settings-modal">
          <div className="settings-modal__body">
            <SettingsFeedback message="" error={error} />
            <SettingsBlock title="同步配置" description="填写自建服务器地址和认证 Token 后可同步车票。两项留空可仅在本机使用。">
              <div ref={syncServerFieldRef}>
                <IonItem lines="full">
                  <IonLabel position="stacked">同步服务器</IonLabel>
                  <IonInput
                    value={draftServerUrl}
                    placeholder="https://tripbox.example.org"
                    onIonFocus={() => {
                      void focusSyncSettingsField(syncServerFieldRef);
                    }}
                    onIonInput={(event) => setDraftServerUrl(event.detail.value ?? '')}
                  />
                </IonItem>
              </div>
              <div ref={syncTokenFieldRef}>
                <IonItem lines="none">
                  <IonLabel position="stacked">认证 Token</IonLabel>
                  <IonInput
                    value={draftAuthToken}
                    type="password"
                    placeholder="服务器认证 Token"
                    onIonFocus={() => {
                      void focusSyncSettingsField(syncTokenFieldRef);
                    }}
                    onIonInput={(event) => setDraftAuthToken(event.detail.value ?? '')}
                  />
                </IonItem>
              </div>
            </SettingsBlock>
          </div>
        </IonContent>
      </IonModal>
    </>
  );
};

export default SyncSection;
