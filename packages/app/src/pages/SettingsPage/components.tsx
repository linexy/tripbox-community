import { IonText } from '@ionic/react';
import { ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export function SettingsBlock(props: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="settings-block">
      <div className="settings-block__header">
        <h2>{props.title}</h2>
        {props.description && <p>{props.description}</p>}
      </div>
      <div className="settings-block__body">
        {props.children}
      </div>
    </section>
  );
}

export function SettingsMenuButton(props: {
  icon: LucideIcon;
  title: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  const Icon = props.icon;

  return (
    <button
      className="settings-menu-item"
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
    >
      <span className="settings-menu-item__icon">
        <Icon size={21} />
      </span>
      <span className="settings-menu-item__content">
        <strong>{props.title}</strong>
      </span>
      <ChevronRight size={18} />
    </button>
  );
}

export function SettingsFeedback(props: { message: string; error: string }) {
  return (
    <>
      {props.message && (
        <div className="settings-feedback settings-feedback--success">
          <IonText color="success">
            <p>{props.message}</p>
          </IonText>
        </div>
      )}
      {props.error && (
        <div className="settings-feedback settings-feedback--error">
          <IonText color="danger">
            <p>{props.error}</p>
          </IonText>
        </div>
      )}
    </>
  );
}
