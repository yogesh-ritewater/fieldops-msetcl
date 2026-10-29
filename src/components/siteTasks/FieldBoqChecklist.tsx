import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useSiteDispatchOrder } from '@/hooks/useDispatchOrders';
import { saveFieldDeliveryChecklist } from '@/hooks/useDeliveryChecklistSave';
import { MaterialDeliveryChecklist } from '@/components/siteTasks/MaterialDeliveryChecklist';
import {
  getDeliveryItems, answerKey, isDeliveryKey, completedRows, SIGNED_PHOTOS_KEY, SIGNED_PDFS_KEY,
} from '@/lib/materialDeliveryChecklist';
import { buildDeliveryPrintHtml, openDeliveryPrint } from '@/lib/deliveryPrint';
import type { SiteTask } from '@/types';

/**
 * FE's receive form on the Material Delivery task — the BOQ checklist the
 * Site Representative used to fill: Received Quantity, Serial No. (scanner),
 * photos, remarks and the signed copy. Saved onto the task itself.
 */
export function FieldBoqChecklist({ task, open, onClose, readOnly = false }: {
  task: SiteTask; open: boolean; onClose: () => void;
  /** Submitted / approved: view only, no Save. */
  readOnly?: boolean;
}) {
  const { showToast } = useToast();
  const { order } = useSiteDispatchOrder(task.id);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [photoEdits, setPhotoEdits] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);

  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries(task.subtaskAnswers ?? {})) if (isDeliveryKey(k)) answers[k] = v.value;
  Object.assign(answers, edits);
  const photos: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(task.subtaskPhotos ?? {})) if (isDeliveryKey(k)) photos[k] = v;
  Object.assign(photos, photoEdits);
  const surveyQty = Object.fromEntries(getDeliveryItems().map((i) => [i.key, answers[answerKey(i.key, 'survey')] ?? null]));
  const docInfo = {
    siteName: task.siteName, siteCode: task.siteCode, taskCode: task.taskCode,
    projectName: task.projectName, city: task.city, warehouseName: order?.warehouseName ?? null,
    dispatchDate: order?.dispatchDate ?? null,
    dispatchNote: order?.dispatchNote ?? null,
  };
  const hasSigned = !!(photos[SIGNED_PHOTOS_KEY]?.length || photos[SIGNED_PDFS_KEY]?.length);
  const ordered = order?.additional ?? false;

  async function save() {
    setBusy(true);
    try {
      const n = await saveFieldDeliveryChecklist(task, answers, photos);
      setEdits({}); setPhotoEdits({});
      showToast(n ? 'Saved' : 'Nothing new to save', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <MaterialDeliveryChecklist
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      orderedOnly={ordered}
      mode={readOnly ? 'view' : 'field'}
      compact={!readOnly}
      title={`${task.siteName} · ${task.taskCode}`}
      answers={answers}
      onAnswer={(k, v) => setEdits((p) => ({ ...p, [k]: v }))}
      photos={photos}
      onPhotos={(k, urls) => setPhotoEdits((p) => ({ ...p, [k]: urls }))}
      surveyQty={surveyQty}
      surveyLoading={false}
      showErrors={false}
      disabled={busy}
      taskCode={task.taskCode}
      taskId={task.id}
      docInfo={docInfo}
      footer={(
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <p className="text-xs text-gray-500 sm:mr-auto">
            {completedRows(answers, photos, true, false)}/{getDeliveryItems().length} items filled · signed copy {hasSigned ? 'uploaded' : 'missing'}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {!readOnly && <Button type="button" size="sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>}
            <Button type="button" variant="outline" size="sm"
              onClick={() => { if (!openDeliveryPrint(buildDeliveryPrintHtml(docInfo, answers, surveyQty, new Date(), ordered))) showToast('Allow pop-ups to download the PDF', 'error'); }}>
              Download PDF
            </Button>
          </div>
        </div>
      )}
    />
  );
}
