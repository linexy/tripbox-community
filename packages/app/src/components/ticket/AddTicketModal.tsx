import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  IonModal,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonButtons,
  IonButton,
  IonSpinner,
  useIonToast,
} from '@ionic/react';
import { ScanLine } from 'lucide-react';
import type { TicketType } from '@tripbox/shared';
import TrainTicketForm from './TrainTicketForm';
import FlightTicketForm from './FlightTicketForm';
import { addTrainTicket } from '../../db/repositories/trainTicketRepo';
import { addFlightTicket } from '../../db/repositories/flightTicketRepo';
import {
  recognizeAutoTicketByImage,
  recognizeFlightTicketByImage,
  recognizeTrainTicketByImage,
  type FlightTicketOcrDraft,
  type TrainTicketOcrDraft,
} from '../../services/ticketOcrService';

interface AddTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  sharedImageFile?: File | null;
  onSharedImageConsumed?: () => void;
}

const AddTicketModal: React.FC<AddTicketModalProps> = ({
  isOpen,
  onClose,
  sharedImageFile,
  onSharedImageConsumed,
}) => {
  const [ticketType, setTicketType] = useState<TicketType>('train');
  const [trainOcrDraft, setTrainOcrDraft] = useState<TrainTicketOcrDraft | undefined>(undefined);
  const [flightOcrDraft, setFlightOcrDraft] = useState<FlightTicketOcrDraft | undefined>(undefined);
  const [trainFormKey, setTrainFormKey] = useState(0);
  const [flightFormKey, setFlightFormKey] = useState(0);
  const [recognizing, setRecognizing] = useState(false);
  const [recognizingMessage, setRecognizingMessage] = useState('');
  const [present] = useIonToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ocrRequestIdRef = useRef(0);

  const handleClose = () => {
    ocrRequestIdRef.current += 1;
    setTicketType('train');
    setTrainOcrDraft(undefined);
    setFlightOcrDraft(undefined);
    setTrainFormKey(0);
    setFlightFormKey(0);
    setRecognizing(false);
    setRecognizingMessage('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onClose();
  };

  const runAutoOcrForSharedFile = useCallback(async (file: File) => {
    const requestId = ocrRequestIdRef.current + 1;
    ocrRequestIdRef.current = requestId;

    try {
      setRecognizing(true);
      setRecognizingMessage('正在自动识别分享截图并填入车票信息...');
      const result = await recognizeAutoTicketByImage(file);
      if (ocrRequestIdRef.current !== requestId) {
        return;
      }

      setTicketType(result.ticketType);
      if (result.ticketType === 'train') {
        setTrainOcrDraft(result.draft);
        setTrainFormKey((current) => current + 1);
      } else {
        setFlightOcrDraft(result.draft);
        setFlightFormKey((current) => current + 1);
      }

      present({
        message: `已自动识别为${result.ticketType === 'train' ? '火车票' : '飞机票'}，请核对后保存`,
        duration: 2000,
        color: 'success',
      });
    } catch (error) {
      if (ocrRequestIdRef.current !== requestId) {
        return;
      }
      present({
        message: error instanceof Error ? error.message : '截图 OCR 识别失败',
        duration: 2400,
        color: 'danger',
      });
    } finally {
      if (ocrRequestIdRef.current === requestId) {
        setRecognizing(false);
        setRecognizingMessage('');
      }
    }
  }, [present]);

  useEffect(() => {
    if (!isOpen || !sharedImageFile) {
      return;
    }

    onSharedImageConsumed?.();
    void runAutoOcrForSharedFile(sharedImageFile);
  }, [isOpen, sharedImageFile, onSharedImageConsumed, runAutoOcrForSharedFile]);

  const handleSelectOcrImage = () => {
    if (recognizing) {
      return;
    }

    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const requestId = ocrRequestIdRef.current + 1;
    ocrRequestIdRef.current = requestId;
    const targetType = ticketType;

    try {
      setRecognizing(true);
      setRecognizingMessage(`正在识别${targetType === 'train' ? '火车票' : '飞机票'}...`);
      if (targetType === 'train') {
        const result = await recognizeTrainTicketByImage(file);
        if (ocrRequestIdRef.current !== requestId) {
          return;
        }
        setTrainOcrDraft(result.draft);
        setTrainFormKey((current) => current + 1);
      } else {
        const result = await recognizeFlightTicketByImage(file);
        if (ocrRequestIdRef.current !== requestId) {
          return;
        }
        setFlightOcrDraft(result.draft);
        setFlightFormKey((current) => current + 1);
      }
      present({
        message: `${targetType === 'train' ? '火车票' : '机票'} OCR 识别完成，请核对后保存`,
        duration: 1800,
        color: 'success',
      });
    } catch (error) {
      if (ocrRequestIdRef.current !== requestId) {
        return;
      }
      present({
        message: error instanceof Error ? error.message : 'OCR 识别失败',
        duration: 2200,
        color: 'danger',
      });
    } finally {
      if (ocrRequestIdRef.current === requestId) {
        setRecognizing(false);
        setRecognizingMessage('');
      }
    }
  };

  return (
    <IonModal isOpen={isOpen} onDidDismiss={handleClose}>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={handleClose}>取消</IonButton>
          </IonButtons>
          <IonTitle>添加车票</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={handleSelectOcrImage} disabled={recognizing}>
              <ScanLine size={20} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
        <IonToolbar>
          <IonSegment
            value={ticketType}
            disabled={recognizing}
            onIonChange={(e) => {
              ocrRequestIdRef.current += 1;
              setTicketType(e.detail.value as TicketType);
            }}
          >
            <IonSegmentButton value="train">
              <IonLabel>火车票</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="flight">
              <IonLabel>飞机票</IonLabel>
            </IonSegmentButton>
          </IonSegment>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {recognizing && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              margin: '12px 16px 0',
              padding: '10px 14px',
              borderRadius: '12px',
              background: 'var(--app-highlight-primary)',
              color: 'var(--ion-color-primary)',
              fontSize: '14px',
              fontWeight: 500,
            }}
          >
            <IonSpinner name="crescent" style={{ width: '18px', height: '18px' }} />
            <span>{recognizingMessage || '正在识别票据截图...'}</span>
          </div>
        )}
        {ticketType === 'train' ? (
          <TrainTicketForm
            key={`train-${trainFormKey}`}
            initialValues={trainOcrDraft}
            onSubmit={async (data) => {
              await addTrainTicket(data);
              present({ message: '火车票添加成功', duration: 1500, color: 'success' });
              handleClose();
            }}
            onCancel={handleClose}
            showCancelButton={false}
          />
        ) : (
          <FlightTicketForm
            key={`flight-${flightFormKey}`}
            initialValues={flightOcrDraft}
            onSubmit={async (data) => {
              await addFlightTicket(data);
              present({ message: '飞机票添加成功', duration: 1500, color: 'success' });
              handleClose();
            }}
            onCancel={handleClose}
            showCancelButton={false}
          />
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            void handleFileChange(event);
          }}
        />
      </IonContent>
    </IonModal>
  );
};

export default AddTicketModal;
