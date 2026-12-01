import { useState } from 'react';
import { useParams, useHistory } from 'react-router-dom';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonBackButton,
  IonButton,
  IonSpinner,
  IonAlert,
  useIonToast,
} from '@ionic/react';
import { Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Ticket } from '@tripbox/shared';
import db from '../../db/database';
import { updateTrainTicket, deleteTrainTicket } from '../../db/repositories/trainTicketRepo';
import { updateFlightTicket, deleteFlightTicket } from '../../db/repositories/flightTicketRepo';
import TrainTicketForm from '../../components/ticket/TrainTicketForm';
import FlightTicketForm from '../../components/ticket/FlightTicketForm';

const TicketDetailPage: React.FC = () => {
  const { type, id } = useParams<{ type: string; id: string }>();
  const history = useHistory();
  const [present] = useIonToast();
  const [showDelete, setShowDelete] = useState(false);

  const ticket = useLiveQuery(async (): Promise<Ticket | null> => {
    if (type === 'train') return (await db.trainTickets.get(id)) ?? null;
    if (type === 'flight') return (await db.flightTickets.get(id)) ?? null;
    return null;
  }, [type, id]);

  const isLoading = ticket === undefined;

  const handleDelete = async () => {
    if (!ticket) return;
    if (ticket.type === 'train') await deleteTrainTicket(ticket.id);
    else await deleteFlightTicket(ticket.id);
    present({ message: '车票已删除', duration: 1500, color: 'danger' });
    history.goBack();
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tickets" text="返回" />
          </IonButtons>
          <IonTitle>{(ticket?.type ?? type) === 'train' ? '编辑火车票' : '编辑飞机票'}</IonTitle>
          <IonButtons slot="end">
            {ticket && (
              <IonButton color="danger" onClick={() => setShowDelete(true)}>
                <Trash2 size={20} />
              </IonButton>
            )}
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent fullscreen>
        {isLoading && (
          <div style={{ textAlign: 'center', padding: '48px' }}>
            <IonSpinner />
          </div>
        )}

        {!isLoading && !ticket && (
          <div style={{ textAlign: 'center', padding: '48px', color: 'var(--app-text-muted)' }}>
            未找到该车票
          </div>
        )}

        {ticket?.type === 'train' && (
          <TrainTicketForm
            key={ticket.id}
            initialValues={ticket}
            submitLabel="保存修改"
            onSubmit={async (data) => {
              await updateTrainTicket(ticket.id, data);
              present({ message: '修改已保存', duration: 1500, color: 'success' });
              history.goBack();
            }}
            onCancel={() => history.goBack()}
            showCancelButton={false}
          />
        )}

        {ticket?.type === 'flight' && (
          <FlightTicketForm
            key={ticket.id}
            initialValues={ticket}
            submitLabel="保存修改"
            onSubmit={async (data) => {
              await updateFlightTicket(ticket.id, data);
              present({ message: '修改已保存', duration: 1500, color: 'success' });
              history.goBack();
            }}
            onCancel={() => history.goBack()}
            showCancelButton={false}
          />
        )}
      </IonContent>

      <IonAlert
        isOpen={showDelete}
        onDidDismiss={() => setShowDelete(false)}
        header="确认删除"
        message="删除后可通过数据同步恢复，确定要删除吗？"
        buttons={[
          { text: '取消', role: 'cancel' },
          { text: '删除', role: 'destructive', handler: handleDelete },
        ]}
      />
    </IonPage>
  );
};

export default TicketDetailPage;
