import { lazy, Suspense, useState } from 'react';
import { IonFab, IonFabButton, IonSpinner } from '@ionic/react';
import { Plus } from 'lucide-react';

const AddTicketModal = lazy(() => import('./AddTicketModal'));

const AddTicketFAB: React.FC = () => {
  const [showModal, setShowModal] = useState(false);

  return (
    <>
      <IonFab vertical="bottom" horizontal="end" slot="fixed">
        <IonFabButton onClick={() => setShowModal(true)}>
          <Plus size={28} />
        </IonFabButton>
      </IonFab>
      {showModal && (
        <Suspense fallback={<div style={{ textAlign: 'center', padding: '24px' }}><IonSpinner /></div>}>
          <AddTicketModal isOpen={showModal} onClose={() => setShowModal(false)} />
        </Suspense>
      )}
    </>
  );
};

export default AddTicketFAB;
