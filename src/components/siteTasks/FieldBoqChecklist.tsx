import { useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ArrowLeft, Camera } from 'lucide-react';
import { PhotoZone } from '@/components/photos/PhotoZone';
import { BarcodeScanDialog } from '@/components/siteTasks/BarcodeScanDialog';
import { ScanLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useSiteDispatchOrder } from '@/hooks/useDispatchOrders';
import { saveFieldDeliveryChecklist } from '@/hooks/useDeliveryChecklistSave';
import { MaterialDeliveryChecklist } from '@/components/siteTasks/MaterialDeliveryChecklist';
import {
  getDeliveryItems, answerKey, photoKey, isDeliveryKey, completedRows, readRemarks, addRemark, REMARK_ROLE_LABEL, SIGNED_PHOTOS_KEY, SIGNED_PDFS_KEY,
} from '@/lib/materialDeliveryChecklist';
import { buildDeliveryPrintHtml, openDeliveryPrint } from '@/lib/deliveryPrint';
import { useAuthStore } from '@/store/authStore';
import type { SiteTask } from '@/types';

/**
 * FE's receive form on the Material Delivery task — the BOQ checklist the
 * Site Representative used to fill: Received Quantity, Serial No. (scanner),
 * photos, remarks and the signed copy. Saved onto the task itself.
 */
export function FieldBoqChecklist({ task, open, onClose, readOnly = false, onSubmit }: {
  task: SiteTask; open: boolean; onClose: () => void;
  /** Submitted / approved: view only, no Save. */
  readOnly?: boolean;
  /** Material Delivery opens straight on this table: Submit sends it for approval. */
  onSubmit?: (answers: Record<string, string>, photos: Record<string, string[]>) => Promise<boolean>;
}) {
  const { showToast } = useToast();
  const { order } = useSiteDispatchOrder(task.id);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [photoEdits, setPhotoEdits] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const { currentUser } = useAuthStore();
  // Remarks pop-up: the item's earlier remarks (admin / warehouse / FE) + add the FE's.
  const [remarkItem, setRemarkItem] = useState<{ key: string; label: string } | null>(null);
  const [remarkText, setRemarkText] = useState('');
  // Serial No. pop-up (items marked serial required / optional) + barcode scanner.
  const [serialItem, setSerialItem] = useState<{ key: string; label: string; required: boolean } | null>(null);
  const [serialText, setSerialText] = useState('');
  const [scanning, setScanning] = useState(false);

  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries(task.subtaskAnswers ?? {})) if (isDeliveryKey(k)) answers[k] = v.value;
  // FE: Received Qty starts pre-filled with the Warehouse Dispatch Qty (editable).
  if (!readOnly) {
    for (const it of getDeliveryItems()) {
      const rk = answerKey(it.key, 'received');
      // Warehouse figure, else the admin's (if the warehouse has not saved yet).
      const wh = (answers[answerKey(it.key, 'warehouse')] ?? '').trim() || (answers[answerKey(it.key, 'modified')] ?? '').trim();
      if (!(answers[rk] ?? '').trim() && wh) answers[rk] = wh;
    }
  }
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
      if (!onSubmit) onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save', 'error');
    } finally {
      setBusy(false);
    }
  }

  // What still blocks Submit: ordered items (survey / admin qty) need a received
  // quantity, and 'Serial required' items their serial no.
  const v = (k: string) => (answers[k] ?? '').trim();
  const ordered_ = getDeliveryItems().filter((it) => v(answerKey(it.key, 'survey')) || v(answerKey(it.key, 'modified')));
  const noQty = ordered_.find((it) => !v(answerKey(it.key, 'received')));
  const noSerial = ordered_.find((it) => it.serial === 'required' && !v(answerKey(it.key, 'serial')));
  const submitProblem = noQty ? `Enter the received quantity for "${noQty.label}".`
    : noSerial ? `Enter the serial no. for "${noSerial.label}".`
    : !getDeliveryItems().some((it) => v(answerKey(it.key, 'received'))) ? 'Enter the received quantities.'
    : null;
  async function submit() {
    if (!onSubmit || submitProblem) return;
    setBusy(true);
    try {
      await saveFieldDeliveryChecklist(task, answers, photos);
      if (await onSubmit(answers, photos)) { setEdits({}); setPhotoEdits({}); }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not submit', 'error');
    } finally {
      setBusy(false);
    }
  }

  // FE editing: a simple 3-column table (Item · Warehouse Dispatch Qty · Received Qty).
  // View-only keeps the full checklist. The PDF is unchanged either way.
  if (!readOnly) {
    const items = ordered
      ? getDeliveryItems().filter((it) => (answers[answerKey(it.key, 'modified')] ?? '').trim())
      : getDeliveryItems();
    return (
      <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Content aria-describedby={undefined}
            className="fixed inset-0 z-[9999] flex flex-col bg-brand-background focus:outline-none"
            onWheel={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b border-gray-200 bg-white px-3 py-2">
              <button type="button" onClick={() => { if (!busy) onClose(); }} aria-label="Back"
                className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <DialogPrimitive.Title className="text-sm font-bold text-gray-900">Bill of Quantity</DialogPrimitive.Title>
                <p className="truncate text-xs text-gray-500">{task.siteName} · {task.taskCode}</p>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-2">
              <table className="w-full border-collapse bg-white text-sm">
                <thead className="sticky top-0 z-10 bg-gray-100 text-xs text-gray-600 shadow-[0_1px_0_#e5e7eb]">
                  <tr>
                    <th className="border border-gray-200 px-2 py-2 text-left">Item</th>
                    <th className="w-[15%] border border-gray-200 px-1 py-2 text-center">WH Qty</th>
                    <th className="w-[18%] border border-gray-200 px-1 py-2 text-center">Received</th>
                    <th className="w-[52px] border border-gray-200 px-0.5 py-2 text-center">Remarks</th>
                    <th className="w-10 border border-gray-200 px-1 py-2 text-center">Photo</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, i) => {
                    const pk = photoKey(it.key);
                    const n = photos[pk]?.length ?? 0;
                    return (
                      <FieldRow key={it.key} index={i + 1} label={it.label} unit={it.unit}
                        serial={it.serial === 'none' ? null : (answers[answerKey(it.key, 'serial')] ?? '')}
                        serialRequired={it.serial === 'required'}
                        onSerial={() => { setSerialText(answers[answerKey(it.key, 'serial')] ?? ''); setSerialItem({ key: it.key, label: it.label, required: it.serial === 'required' }); }}
                        dispatched={answers[answerKey(it.key, 'warehouse')] || answers[answerKey(it.key, 'modified')] || ''}
                        received={answers[answerKey(it.key, 'received')] ?? ''}
                        onReceived={(v) => setEdits((p) => ({ ...p, [answerKey(it.key, 'received')]: v }))}
                        remarks={answers[answerKey(it.key, 'remarks')] ?? ''}
                        onRemarks={() => { setRemarkText(''); setRemarkItem({ key: it.key, label: it.label }); }}
                        photoCount={n} disabled={busy}
                        photoZone={(
                          <PhotoZone label={`Photos — ${it.label}`} photos={photos[pk] ?? []}
                            onPhotosChange={(urls) => setPhotoEdits((p) => ({ ...p, [pk]: urls }))}
                            disabled={busy} taskNum={task.taskCode} taskId={task.id} subtaskId={`dl-${it.key}`} photoType="subtask" />
                        )} />
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-2 border-t border-gray-200 bg-white px-3 py-2">
              <p className="text-xs text-gray-500">
                {/* with item photos: completedRows(answers, photos, true, false) */}
                {completedRows(answers, photos, false)}/{getDeliveryItems().length} items filled
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
                <Button type="button" variant="outline"
                  onClick={() => { if (!openDeliveryPrint(buildDeliveryPrintHtml(docInfo, answers, surveyQty, new Date(), ordered))) showToast('Allow pop-ups to download the PDF', 'error'); }}>
                  Download PDF
                </Button>
              </div>
              {onSubmit && (
                <>
                  {submitProblem && <p className="text-center text-xs text-amber-700">{submitProblem}</p>}
                  <Button type="button" className="w-full bg-green-600 hover:bg-green-700" onClick={submit} disabled={busy || !!submitProblem}>
                    {busy ? 'Submitting…' : 'Submit for Approval'}
                  </Button>
                </>
              )}
            </div>
            {serialItem && (
              <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setSerialItem(null)}>
                <div className="w-full max-w-md rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
                  <h3 className="text-base font-semibold text-gray-900">Serial No. — {serialItem.label}{serialItem.required && <span className="text-brand-red"> *</span>}</h3>
                  <p className="mt-1 text-xs text-gray-500">Type it, or scan the barcode. Several units: separate with commas.</p>
                  <div className="mt-3 flex gap-2">
                    <input autoFocus value={serialText} onChange={(e) => setSerialText(e.target.value)} placeholder="Serial number"
                      className="h-10 flex-1 rounded border border-gray-300 px-2 text-sm focus:border-brand-blue focus:outline-none" />
                    <button type="button" onClick={() => setScanning(true)} aria-label="Scan barcode"
                      className="flex h-10 w-11 items-center justify-center rounded border border-gray-300 text-brand-blue">
                      <ScanLine className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" onClick={() => setSerialItem(null)}>Cancel</Button>
                    <Button type="button" onClick={() => {
                      setEdits((p) => ({ ...p, [answerKey(serialItem.key, 'serial')]: serialText.trim() }));
                      setSerialItem(null);
                    }}>Done</Button>
                  </div>
                  <p className="mt-2 text-center text-xs text-gray-400">Tap Save on the table to keep it.</p>
                </div>
              </div>
            )}
            <BarcodeScanDialog open={scanning} title={serialItem?.label ?? ''} onClose={() => setScanning(false)}
              onResult={(code) => {
                const list = serialText.trim() ? serialText.split(/s*,s*/) : [];
                if (!list.includes(code)) setSerialText([...list, code].join(', '));
                setScanning(false);
              }} />
            {remarkItem && (
              <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setRemarkItem(null)}>
                <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
                  <h3 className="text-base font-semibold text-gray-900">Remarks — {remarkItem.label}</h3>
                  <div className="mt-3 flex-1 overflow-y-auto">
                    {readRemarks(answers, remarkItem.key).length === 0 ? (
                      <p className="text-sm text-gray-400">No remarks yet.</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {readRemarks(answers, remarkItem.key).map((r, i) => (
                          <li key={i} className="rounded-lg bg-gray-50 px-3 py-2">
                            <p className="text-xs text-gray-500">
                              <span className="font-semibold text-gray-700">{REMARK_ROLE_LABEL[r.role]}</span>
                              {r.by && <> · {r.by}</>}
                              {r.at > 0 && <> · {new Date(r.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</>}
                            </p>
                            <p className="text-sm text-gray-900">{r.text}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <label className="mt-3 flex flex-col gap-1 text-xs text-gray-600">
                    Your remark (Field Engineer)
                    <textarea rows={3} autoFocus value={remarkText} onChange={(e) => setRemarkText(e.target.value)}
                      className="rounded border border-gray-300 px-2 py-1.5 text-sm focus:border-brand-blue focus:outline-none" />
                  </label>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" onClick={() => setRemarkItem(null)}>Close</Button>
                    <Button type="button" disabled={!remarkText.trim()} onClick={() => {
                      const patch = addRemark(answers, remarkItem.key, 'fe', currentUser?.name ?? 'Field Engineer', remarkText);
                      setEdits((p) => ({ ...p, ...patch }));
                      setRemarkItem(null);
                    }}>Add remark</Button>
                  </div>
                  <p className="mt-2 text-center text-xs text-gray-400">Tap Save on the table to keep it.</p>
                </div>
              </div>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    );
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

/** One table row. Photos: a small camera button; tapping it opens the uploader under the row. */
function FieldRow({ index, label, unit, serial, serialRequired, onSerial, dispatched, received, onReceived, remarks, onRemarks, photoCount, disabled, photoZone }: {
  index: number; label: string; unit: string; dispatched: string; received: string;
  /** null = item takes no serial. */
  serial: string | null; serialRequired: boolean; onSerial: () => void;
  onReceived: (v: string) => void; remarks: string; onRemarks: () => void;
  photoCount: number; disabled: boolean; photoZone: React.ReactNode;
}) {
  const [showPhotos, setShowPhotos] = useState(false);
  const cellInput = 'h-9 w-full rounded border border-gray-300 px-1.5 text-sm focus:border-brand-blue focus:outline-none';
  return (
    <>
      <tr>
        <td className="border border-gray-200 px-2 py-1.5 align-middle">
          <p className="font-medium text-gray-900">{index}. {label} <span className="text-xs font-normal text-gray-400">({unit})</span></p>
          {serial !== null && (
            <button type="button" onClick={onSerial} disabled={disabled}
              className={`mt-0.5 max-w-full truncate text-left text-xs ${serial ? 'text-green-700' : serialRequired ? 'text-brand-red' : 'text-brand-blue'}`}>
              S/N: {serial || `Add${serialRequired ? ' *' : ''}`}
            </button>
          )}
        </td>
        <td className="border border-gray-200 bg-gray-100 px-1 py-1.5 text-center align-middle font-semibold text-gray-700">{dispatched || '—'}</td>
        <td className="border border-gray-200 px-1 py-1 align-middle">
          <input inputMode="decimal" value={received} disabled={disabled} onChange={(e) => onReceived(e.target.value)}
            className={`${cellInput} text-center`} />
        </td>
        <td className="border border-gray-200 px-1 py-1 align-middle">
          {/* Tap to see all remarks and add one (pop-up). Shows the latest. */}
          <button type="button" onClick={onRemarks} disabled={disabled}
            className="flex h-8 w-full items-center rounded border border-gray-300 px-1 text-left text-[11px] leading-tight text-gray-700">
            <span className="w-full truncate text-center">{remarks ? <span className="text-green-700">View</span> : <span className="text-gray-400">Add…</span>}</span>
          </button>
        </td>
        <td className="border border-gray-200 px-1 py-1 text-center align-middle">
          <button type="button" onClick={() => setShowPhotos((v) => !v)} aria-label="Photos"
            className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border ${showPhotos ? 'border-brand-blue bg-blue-50' : 'border-gray-200'} ${photoCount ? 'text-green-700' : 'text-brand-blue'}`}>
            <Camera className="h-4 w-4" />
            {photoCount > 0 && (
              <span className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-green-600 px-1 text-[10px] font-bold leading-[18px] text-white">{photoCount}</span>
            )}
          </button>
        </td>
      </tr>
      {showPhotos && (
        <tr><td colSpan={5} className="border border-gray-200 bg-gray-50 p-2">{photoZone}</td></tr>
      )}
    </>
  );
}
