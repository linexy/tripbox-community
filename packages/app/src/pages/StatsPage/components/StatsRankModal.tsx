import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonModal,
  IonTitle,
  IonToolbar,
} from '@ionic/react';

interface Props {
  isOpen: boolean;
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}

export default function StatsRankModal({
  isOpen,
  title,
  children,
  onClose,
}: Props) {
  return (
    <IonModal
      isOpen={isOpen}
      onDidDismiss={onClose}
      initialBreakpoint={0.78}
      breakpoints={[0, 0.78]}
      className="stats-rank-modal"
      >
        <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={onClose}>关闭</IonButton>
          </IonButtons>
          <IonTitle>{title}</IonTitle>
        </IonToolbar>
        </IonHeader>
        <IonContent>
          <div className="stats-rank-modal__content">
            {children}
          </div>
        </IonContent>
    </IonModal>
  );
}
