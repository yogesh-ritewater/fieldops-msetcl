import { useEffect, useState } from 'react';
import { MapPin, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useAuthStore } from '@/store/authStore';
import { setDispatchDate, useWarehouseDispatchOrders } from '@/hooks/useDispatchOrders';
import { useSiteTasks } from '@/hooks/useSiteTasks';
import { saveWarehouseCells } from '@/hooks/useDeliveryChecklistSave';
import { MaterialDeliveryChecklist } from '@/components/siteTasks/MaterialDeliveryChecklist';
import { getDeliveryItems, answerKey, isDeliveryKey, logChangedRemarks } from '@/lib/materialDeliveryChecklist';
import { useAuthStore as useAuth } from '@/store/authStore';
import { formatDate } from '@/lib/taskUtils';
import { buildDeliveryPrintHtml, openDeliveryPrint } from '@/lib/deliveryPrint';
import type { DispatchOrder } from '@/types';

/**
 * Warehouse dashboard — the Dispatch Orders assigned to this user's warehouse.
 * Each opens the site's BOQ checklist, where the warehouse fills Warehouse
 * Quantity and Remarks only; every other column is read-only.
 */
/** Badge text vs today: future → scheduled, today → today, past → dispatched. */
function dispatchBadge(date: string): string {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const when = formatDate(new Date(date + 'T00:00:00'));
  if (date > today) return `Scheduled for dispatch on ${when}`;
  if (date === today) return 'Dispatching today';
  return `✓ Dispatched on ${when}`;
}

export function WarehouseDashboardPage() {
  const { currentUser } = useAuthStore();
  const { orders: allOrders, loading, error } = useWarehouseDispatchOrders(currentUser?.warehouseId);
  // Only DOs the Project Manager has released (saved the BOQ checklist).
  const orders = allOrders.filter((o) => o.released);
  const [openOrder, setOpenOrder] = useState<DispatchOrder | null>(null);
  // Re-render every minute so the dispatch badges follow the real date (e.g. past midnight).
  const [, setTick] = useState(0);
  useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 60_000); return () => clearInterval(id); }, []);

  if (!currentUser?.warehouseId) {
    return (
      <div className="mx-auto max-w-2xl py-16 text-center text-sm text-gray-500">
        Your account is not linked to a warehouse yet. Ask an admin to set it in Engineers → Edit User.
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 pb-24">
      <div>
        <h2 className="text-xl font-bold text-gray-900">Dispatch Orders</h2>
        <p className="text-sm text-gray-500">{currentUser.warehouseName ?? 'Your warehouse'} — sites assigned to dispatch from here</p>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load Dispatch Orders: {error}</p>}

      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading…</p>
      ) : orders.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-400">No Dispatch Orders assigned to your warehouse yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {orders.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-4">
              <Truck className="h-5 w-5 shrink-0 text-brand-blue" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs font-bold text-gray-900">{o.taskCode ?? o.siteCode}{o.additional && <span className="ml-2 rounded bg-purple-100 px-1.5 font-sans text-purple-700">Additional DO</span>}
                  {/* Status: Dispatched once a dispatch date is set, else pending. */}
                  {o.dispatchDate
                    ? <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 font-sans text-green-700">{dispatchBadge(o.dispatchDate)}</span>
                    : <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 font-sans text-amber-700">Pending dispatch</span>}
                </p>
                <p className="font-semibold text-gray-900">{o.siteName}</p>
                <p className="flex flex-wrap gap-x-3 text-xs text-gray-500">
                  {o.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{o.city}</span>}
                  {o.projectName && <span>{o.projectName}</span>}
                  <span>DO created {formatDate(o.createdAt)}</span>
                </p>
              </div>
              <Button size="sm" onClick={() => setOpenOrder(o)} disabled={!o.taskId}>
                {o.taskId ? 'Open BOQ checklist' : 'No checklist yet'}
              </Button>
            </div>
          ))}
        </div>
      )}

      {openOrder && <WarehouseChecklist order={openOrder} onClose={() => setOpenOrder(null)} />}
    </div>
  );
}

/** The site's BOQ checklist in warehouse mode (Warehouse Quantity + Remarks editable). */
function WarehouseChecklist({ order, onClose }: { order: DispatchOrder; onClose: () => void }) {
  const { siteTasks, loading } = useSiteTasks(order.siteId);
  const { showToast } = useToast();
  const task = siteTasks.find((t) => t.id === order.taskId) ?? null;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { currentUser } = useAuth();
  const [dispatchDate, setDate] = useState(order.dispatchDate ?? '');
  // Dispatch date pop-up: saved on its own Save, straight onto the DO.
  const [picking, setPicking] = useState(false);
  // Dispatch date only once every ordered item's Warehouse Dispatch Qty is filled AND saved.
  const storedVal = (k: string) => (task?.subtaskAnswers?.[k]?.value ?? '').trim();
  const orderedKeys = getDeliveryItems().map((it) => it.key)
    .filter((k) => storedVal(answerKey(k, 'modified')) || (!order.additional && storedVal(answerKey(k, 'survey'))));
  const boqSaved = !!task && orderedKeys.length > 0
    && orderedKeys.every((k) => storedVal(answerKey(k, 'warehouse')))
    && Object.keys(edits).length === 0;
  const [dispatchNote, setNote] = useState(order.dispatchNote ?? '');
  const [draftNote, setDraftNote] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [dateSaving, setDateSaving] = useState(false);
  async function saveDate() {
    if (!draftDate && !draftNote.trim()) { showToast('Pick a date, or give the reason there is none', 'error'); return; }
    setDateSaving(true);
    try {
      await setDispatchDate(order.id, draftDate || null, draftDate ? null : draftNote.trim());
      setDate(draftDate);
      setNote(draftDate ? '' : draftNote.trim());
      setPicking(false);
      showToast('Dispatch date saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save the date', 'error');
    } finally {
      setDateSaving(false);
    }
  }

  // The task's current checklist values, with this session's unsaved edits on top.
  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries(task?.subtaskAnswers ?? {})) if (isDeliveryKey(k)) answers[k] = v.value;
  // Warehouse Dispatch Qty starts pre-filled with the admin's Recommended by Project Manager quantity.
  for (const it of getDeliveryItems()) {
    const wk = answerKey(it.key, 'warehouse');
    if ((answers[wk] ?? '').trim()) continue;
    // Only from what the admin approved (Recommended by Project Manager) — never the raw survey.
    const ordered = (answers[answerKey(it.key, 'modified')] ?? '').trim();
    if (ordered) answers[wk] = ordered;
  }
  Object.assign(answers, edits);
  const photos: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(task?.subtaskPhotos ?? {})) if (isDeliveryKey(k)) photos[k] = v;
  // Survey figures come from the snapshot the admin's DO save copied onto the task.
  const surveyQty = Object.fromEntries(getDeliveryItems().map((i) => [i.key, answers[answerKey(i.key, 'survey')] ?? null]));

  async function save() {
    if (!task) return;
    // Order: fill & Save quantities first, then Schedule dispatch date (mandatory before dispatch).
    setSaving(true);
    try {
      const stored = Object.fromEntries(Object.entries(task.subtaskAnswers ?? {}).map(([k, v]) => [k, v.value]));
      const n = await saveWarehouseCells(task, logChangedRemarks(stored, answers, 'warehouse', currentUser?.name ?? 'Warehouse'));
      showToast(n ? 'Saved' : 'No changes to save', 'success');
      setEdits({});
      // Stay open: next step is Schedule dispatch date (enabled once saved).
    } catch (err) {
      console.error('[WarehouseChecklist] save failed:', err);
      showToast(err instanceof Error ? err.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <MaterialDeliveryChecklist
      open
      onClose={() => { if (!saving) onClose(); }}
      mode="warehouse"
      orderedOnly={order.additional}
      title={`${order.siteName} · ${order.taskCode ?? order.siteCode}`}
      answers={answers}
      onAnswer={(k, v) => setEdits((prev) => ({ ...prev, [k]: v }))}
      photos={photos}
      onPhotos={() => { /* read-only for the warehouse */ }}
      surveyQty={surveyQty}
      surveyLoading={loading}
      showErrors={false}
      disabled={saving || !task}
      taskCode={order.taskCode ?? ''}
      taskId={order.taskId ?? ''}
      docInfo={{
        siteName: order.siteName,
        siteCode: order.siteCode,
        taskCode: order.taskCode ?? '',
        projectName: order.projectName,
        city: order.city,
        warehouseName: order.warehouseName,
        siteRepName: order.siteRepName,
        dispatchDate: dispatchDate || null, dispatchNote: dispatchNote || null,
      }}
      headerExtra={(
        <>
          {!boqSaved && !dispatchDate && !dispatchNote && (
            <span className="hidden shrink-0 text-xs text-amber-700 sm:inline">Fill & Save all quantities first</span>
          )}
          <Button type="button" size="sm" variant="outline" className="shrink-0"
            disabled={!boqSaved && !dispatchDate && !dispatchNote}
            title={boqSaved ? undefined : 'Fill every Warehouse Dispatch Quantity and Save first'}
            onClick={() => { setDraftDate(dispatchDate); setDraftNote(dispatchNote); setPicking(true); }}>
            {dispatchDate ? `Dispatch: ${formatDate(new Date(dispatchDate + 'T00:00:00'))}` : dispatchNote ? 'Dispatch: no date' : 'Schedule dispatch date *'}
          </Button>
          {picking && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={() => !dateSaving && setPicking(false)}>
              <div className="w-full max-w-xs rounded-xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <h3 className="mb-3 text-base font-semibold text-gray-900">Schedule dispatch date</h3>
                <input type="date" autoFocus className="h-10 w-full rounded border border-gray-200 px-2 text-sm"
                  value={draftDate} onChange={(e) => setDraftDate(e.target.value)} disabled={dateSaving} />
                {!draftDate && (
                  <label className="mt-3 flex flex-col gap-1 text-xs text-gray-600">
                    No date yet? Reason (printed instead of the date)
                    <input className="h-9 rounded border border-gray-200 px-2 text-sm" value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)} disabled={dateSaving} placeholder="e.g. Material awaited from vendor" />
                  </label>
                )}
                <div className="mt-4 flex justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setPicking(false)} disabled={dateSaving}>Cancel</Button>
                  <Button type="button" size="sm" onClick={saveDate} disabled={dateSaving}>{dateSaving ? 'Saving…' : 'Save'}</Button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
      footer={(
        <>
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => {
            const ok = openDeliveryPrint(buildDeliveryPrintHtml({
              siteName: order.siteName, siteCode: order.siteCode, taskCode: order.taskCode ?? '',
              projectName: order.projectName, city: order.city,
              warehouseName: order.warehouseName, siteRepName: order.siteRepName, dispatchDate: dispatchDate || null, dispatchNote: dispatchNote || null,
            }, answers, surveyQty, new Date(), order.additional));
            if (!ok) showToast('Allow pop-ups to download the PDF', 'error');
          }}>Download PDF</Button>
          <Button type="button" size="sm" onClick={save} disabled={saving || !task}>{saving ? 'Saving…' : 'Save'}</Button>
        </>
      )}
    />
  );
}
