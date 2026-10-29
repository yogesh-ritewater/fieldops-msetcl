import { useState } from 'react';
import { CheckCircle2, ChevronRight, MapPin, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useAuthStore } from '@/store/authStore';
import { submitDispatchReceived, useSiteRepDispatchOrders } from '@/hooks/useDispatchOrders';
import { useSiteTasks } from '@/hooks/useSiteTasks';
import { saveSiteRepCells } from '@/hooks/useDeliveryChecklistSave';
import { MaterialDeliveryChecklist } from '@/components/siteTasks/MaterialDeliveryChecklist';
import {
  SIGNED_PDFS_KEY, SIGNED_PHOTOS_KEY, answerKey, completedRows, getDeliveryItems, isDeliveryKey, missingDeliveryCells,
} from '@/lib/materialDeliveryChecklist';
import { buildDeliveryPrintHtml, openDeliveryPrint } from '@/lib/deliveryPrint';
import { formatDate } from '@/lib/taskUtils';
import { cn } from '@/lib/utils';
import type { DispatchOrder } from '@/types';

/**
 * Site Representative — "My Deliveries". Phone-first: the Dispatch Orders
 * assigned to me; each opens the BOQ checklist where I fill Received Quantity,
 * Serial No. (typed or scanned), Photos and Remarks, Save, Download PDF, upload
 * the signed copy, then Submit Received.
 */
export function SiteRepDashboardPage() {
  const { currentUser } = useAuthStore();
  const { orders, loading, error } = useSiteRepDispatchOrders(currentUser?.uid);
  const [open, setOpen] = useState<DispatchOrder | null>(null);
  const pending = orders.filter((o) => o.status !== 'received');
  const done = orders.filter((o) => o.status === 'received');

  const card = (o: DispatchOrder) => (
    <button
      key={o.id}
      type="button"
      onClick={() => setOpen(o)}
      disabled={!o.taskId}
      className="flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm active:bg-blue-50 disabled:opacity-60"
    >
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
        o.status === 'received' ? 'bg-green-50 text-green-600' : 'bg-blue-50 text-brand-blue')}>
        {o.status === 'received' ? <CheckCircle2 className="h-5 w-5" /> : <Truck className="h-5 w-5" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-gray-900">{o.siteName}</p>
        <p className="font-mono text-xs text-gray-500">{o.siteCode}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-gray-500">
          <span>From {o.warehouseName}</span>
          {o.city && <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" />{o.city}</span>}
        </p>
        <p className={cn('mt-1 text-xs font-medium', o.status === 'received' ? 'text-green-700' : 'text-amber-700')}>
          {o.status === 'received'
            ? `Received ${o.receivedAt ? formatDate(o.receivedAt) : ''}`
            : o.taskId ? 'To receive — tap to fill the checklist' : 'Checklist not ready yet'}
        </p>
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-gray-300" />
    </button>
  );

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 pb-24">
      <div>
        <h2 className="text-xl font-bold text-gray-900">My Deliveries</h2>
        <p className="text-sm text-gray-500">Material dispatched to your sites</p>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load: {error}</p>}
      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading…</p>
      ) : orders.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-400">No deliveries assigned to you yet.</p>
      ) : (
        <>
          {pending.length > 0 && <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">To receive ({pending.length})</p>}
          {pending.map(card)}
          {done.length > 0 && <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Received ({done.length})</p>}
          {done.map(card)}
        </>
      )}
      {open && <SiteRepChecklist order={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function SiteRepChecklist({ order, onClose }: { order: DispatchOrder; onClose: () => void }) {
  const { siteTasks, loading } = useSiteTasks(order.siteId);
  const { showToast } = useToast();
  const task = siteTasks.find((t) => t.id === order.taskId) ?? null;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [photoEdits, setPhotoEdits] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const received = order.status === 'received';

  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries(task?.subtaskAnswers ?? {})) if (isDeliveryKey(k)) answers[k] = v.value;
  Object.assign(answers, edits);
  const photos: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(task?.subtaskPhotos ?? {})) if (isDeliveryKey(k)) photos[k] = v;
  Object.assign(photos, photoEdits);
  const surveyQty = Object.fromEntries(getDeliveryItems().map((i) => [i.key, answers[answerKey(i.key, 'survey')] ?? null]));
  const docInfo = {
    siteName: order.siteName, siteCode: order.siteCode, taskCode: order.taskCode ?? '',
    projectName: order.projectName, city: order.city,
    warehouseName: order.warehouseName, siteRepName: order.siteRepName,
  };
  const hasSigned = !!(photos[SIGNED_PHOTOS_KEY]?.length || photos[SIGNED_PDFS_KEY]?.length);
  const total = getDeliveryItems().length;
  const doneRows = completedRows(answers, photos);

  async function save(silent = false) {
    if (!task) return false;
    setBusy(true);
    try {
      const n = await saveSiteRepCells(task, answers, photos);
      setEdits({}); setPhotoEdits({});
      if (!silent) showToast(n ? 'Saved' : 'Nothing new to save', 'success');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const missing = missingDeliveryCells(answers, photos);
    if (missing.length) {
      setShowErrors(true);
      showToast(`Fill all items first — ${missing[0]}${missing.length > 1 ? ` (+${missing.length - 1} more)` : ''}`, 'error');
      return;
    }
    if (!hasSigned) { showToast('Upload the signed copy before submitting', 'error'); return; }
    if (!(await save(true))) return;
    setBusy(true);
    try {
      await submitDispatchReceived(order.id);
      showToast('Delivery submitted as received', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not submit', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <MaterialDeliveryChecklist
      open
      onClose={() => { if (!busy) onClose(); }}
      orderedOnly={order.additional}
      mode={received ? 'view' : 'field'}
      title={`${order.siteName} · ${order.taskCode ?? order.siteCode}`}
      answers={answers}
      onAnswer={(k, v) => setEdits((p) => ({ ...p, [k]: v }))}
      photos={photos}
      onPhotos={(k, urls) => setPhotoEdits((p) => ({ ...p, [k]: urls }))}
      surveyQty={surveyQty}
      surveyLoading={loading}
      showErrors={showErrors}
      disabled={busy || !task}
      taskCode={order.taskCode ?? ''}
      taskId={order.taskId ?? ''}
      docInfo={docInfo}
      footer={(
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <p className="text-xs text-gray-500 sm:mr-auto">
            {received ? 'Submitted as received.' : `${doneRows}/${total} items filled · signed copy ${hasSigned ? 'uploaded' : 'missing'}`}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button type="button" variant="outline" size="sm"
              onClick={() => { if (!openDeliveryPrint(buildDeliveryPrintHtml(docInfo, answers, surveyQty, new Date(), order.additional))) showToast('Allow pop-ups to download the PDF', 'error'); }}>
              Download PDF
            </Button>
            {!received && (
              <Button type="button" variant="outline" size="sm" onClick={() => save()} disabled={busy || !task}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            )}
          </div>
          {!received && (
            <Button type="button" className="w-full bg-green-600 hover:bg-green-700 sm:w-auto" onClick={submit} disabled={busy || !task}>
              Submit Received
            </Button>
          )}
        </div>
      )}
    />
  );
}
