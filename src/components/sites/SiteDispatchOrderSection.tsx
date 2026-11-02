import { useState } from 'react';
import { Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { useAuthStore } from '@/store/authStore';
import { useWarehouses } from '@/hooks/useWarehouses';
import { deleteDispatchOrder, saveDispatchOrder, useSiteDispatchOrder } from '@/hooks/useDispatchOrders';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useDeliveryItems } from '@/hooks/useDeliveryItems';
import { useFieldEngineers } from '@/hooks/useFieldEngineers';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@/firebase/config';
import { useSiteActions } from '@/hooks/useSiteActions';
import { useSiteSurveyBoq } from '@/hooks/useSiteSurveyBoq';
import { clearDeliveryProgress, saveDeliveryChecklist } from '@/hooks/useDeliveryChecklistSave';
import { ADDITIONAL_DO_TEMPLATE, answerKey, deliveryChecklistEnabled, isMaterialDeliveryTask } from '@/lib/materialDeliveryChecklist';
import { formatDate } from '@/lib/taskUtils';
import { useSiteTasks } from '@/hooks/useSiteTasks';
import type { Site, SiteTask, TaskTemplate } from '@/types';

const NONE = '__none__';

/** Logs an FE assignment made from the DO forms (shown in the Lifecycle assignment history). */
async function logAssignment(task: { id: string; taskCode: string; siteId: string; projectId?: string },
  fe: { uid: string; displayName: string; engineerCode?: string | null }, by: { uid: string; name: string }) {
  try {
    await addDoc(collection(db, 'auditLog'), {
      timestamp: serverTimestamp(), uid: by.uid, userName: by.name, action: 'ASSIGN_SITE_TASK',
      detail: `Assigned ${task.taskCode} to ${fe.displayName}`, engineerUid: fe.uid, engineerName: fe.displayName,
      engineerCode: fe.engineerCode ?? null, siteTaskId: task.id, siteId: task.siteId, projectId: task.projectId ?? null,
    });
  } catch (err) { console.warn('[DO] assignment audit failed:', err); }
}

/**
 * Site panel → Dispatch Order (admin). One DO per site: the warehouse that
 * dispatches the BOQ material and the Site Representative who receives it.
 *
 * The DO points at the site's BOQ-checklist task (Material Delivery), which is
 * what the warehouse then opens and fills. On save, the "Required as per
 * Survey" quantities are copied onto that task — a warehouse user cannot read
 * surveys, so this is how they see the figures.
 */
export function SiteDispatchOrderSection({
  site, siteTasks, templates,
}: {
  site: Site;
  siteTasks: SiteTask[];
  templates: readonly TaskTemplate[];
}) {
  // One Dispatch Order per BOQ-checklist task: Material Delivery, plus any
  // "Additional DO" tasks for items ordered later.
  const boqTasks = siteTasks.filter((t) =>
    deliveryChecklistEnabled(templates.find((tp) => tp.taskKey === t.taskKey), t));
  // The admin's Additional DO task type: BOQ checklist on, not Material Delivery.
  const addlTemplate = templates.find((tp) => deliveryChecklistEnabled(tp)
    && !isMaterialDeliveryTask({ taskKey: tp.taskKey, taskLabel: tp.label })) ?? ADDITIONAL_DO_TEMPLATE;
  const addlCount = siteTasks.filter((t) => t.taskKey === addlTemplate.taskKey).length;
  const [addOpen, setAddOpen] = useState(false);
  return (
    <section>
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Dispatch Orders</h4>
      {boqTasks.length === 0 ? (
        <p className="text-xs text-gray-400">Add a Material Delivery (or Additional DO) task to create a Dispatch Order.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {[...boqTasks].sort((a, b) => Number(!isMaterialDeliveryTask(a)) - Number(!isMaterialDeliveryTask(b))).map((t) => <DispatchOrderCard key={t.id} site={site} boqTask={t} />)}
          <Button size="sm" variant="outline" className="self-start" onClick={() => setAddOpen(true)}>+ Additional DO</Button>
        </div>
      )}
      {addOpen && (
        <AdditionalDoDialog site={site} template={addlTemplate} seq={addlCount + 1} onClose={() => setAddOpen(false)} />
      )}
    </section>
  );
}

/**
 * Material Delivery task (admin) → its Dispatch Orders: the main DO and the
 * Additional DOs, managed from inside the task instead of the site panel.
 */
export function TaskDispatchOrders({ task, templates }: { task: SiteTask; templates: readonly TaskTemplate[] }) {
  const { siteTasks } = useSiteTasks(task.siteId);
  // The task carries the site fields a DO needs.
  const site = {
    id: task.siteId, siteCode: task.siteCode, siteName: task.siteName, city: task.city,
    projectId: task.projectId, projectName: task.projectName, projectCode: task.projectCode,
  } as Site;
  return <SiteDispatchOrderSection site={site} siteTasks={siteTasks} templates={templates} />;
}

function DispatchOrderCard({ site, boqTask }: { site: Site; boqTask: SiteTask }) {
  const { currentUser } = useAuthStore();
  const { warehouses } = useWarehouses();
  const { showToast } = useToast();
  const { order, loading } = useSiteDispatchOrder(boqTask.id);

  const [editing, setEditing] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [feUid, setFeUid] = useState(NONE);
  const { engineers } = useFieldEngineers();
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function remove() {
    setSaving(true);
    try {
      await deleteDispatchOrder(boqTask.id);
      showToast('Dispatch Order deleted', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete', 'error');
    } finally {
      setSaving(false);
      setConfirmDelete(false);
    }
  }

  const survey = useSiteSurveyBoq(
    site.id,
    currentUser ? { uid: currentUser.uid, role: currentUser.role } : null,
    editing && !!boqTask,
  );

  const warehouseOptions = warehouses.filter((w) => !w.archived || w.id === order?.warehouseId);

  function startEdit() {
    setWarehouseId(order?.warehouseId ?? '');
    setFeUid(boqTask.assignedTo ?? NONE);
    setEditing(true);
  }

  async function save() {
    if (!currentUser) return;
    const wh = warehouses.find((w) => w.id === warehouseId);
    if (!wh) { showToast('Select a warehouse', 'error'); return; }
    const fe = engineers.find((e) => e.uid === feUid);
    setSaving(true);
    try {
      // New DO = fresh delivery: drop the previous round's filled cells first.
      if (!order) await clearDeliveryProgress(boqTask);
      await saveDispatchOrder({
        site: { id: site.id, siteCode: site.siteCode, siteName: site.siteName, city: site.city, projectName: site.projectName },
        task: { id: boqTask.id, taskCode: boqTask.taskCode },
        warehouse: { id: wh.id, name: wh.name },
        // The FE now receives the material; an older DO keeps its Site Representative.
        siteRep: order?.siteRepUid ? { uid: order.siteRepUid, name: order.siteRepName ?? '' } : null,
        additional: !isMaterialDeliveryTask(boqTask),
      }, currentUser.uid, !order);
      // The chosen FE is the task's assignee — they fill the receive form in it.
      if (fe && fe.uid !== boqTask.assignedTo) {
        await updateDoc(doc(db, 'siteTasks', boqTask.id), {
          assignedTo: fe.uid, assignedToName: fe.displayName, assignedToCode: fe.engineerCode ?? null,
          updatedAt: serverTimestamp(),
        });
        await logAssignment(boqTask, fe, { uid: currentUser.uid, name: currentUser.name });
      }
      // Copy the survey quantities onto the checklist (only cells not yet set).
      if (boqTask && !survey.loading) {
        // Only the survey snapshot is copied; PM / warehouse / received stay blank
        // until each of them fills and saves their own column.
        await saveDeliveryChecklist(boqTask, {}, {}, survey.quantities);
      }
      showToast(order ? 'Dispatch Order updated' : 'Dispatch Order created', 'success');
      setEditing(false);
    } catch (err) {
      console.error('[SiteDispatchOrderSection] save failed:', err);
      showToast(err instanceof Error ? err.message : 'Could not save the Dispatch Order', 'error');
    } finally {
      setSaving(false);
    }
  }

  // An Additional DO only shows once its DO exists (it is created from the pop-up).
  if (!isMaterialDeliveryTask(boqTask) && !order) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-gray-600">{boqTask.taskLabel} <span className="font-mono text-gray-400">{boqTask.taskCode}</span></p>

      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : editing ? (
        <div className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-3">
          <div className="flex flex-col gap-1.5">
            <Label>Warehouse <span className="text-brand-red">*</span></Label>
            {warehouseOptions.length === 0 ? (
              <p className="text-xs text-gray-400">No warehouses yet — add one under Settings → Warehouses.</p>
            ) : (
              <Select value={warehouseId} onValueChange={setWarehouseId}>
                <SelectTrigger disabled={saving}><SelectValue placeholder="Select a warehouse" /></SelectTrigger>
                <SelectContent>
                  {warehouseOptions.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}{w.city ? ` — ${w.city}` : ''}{w.state ? `, ${w.state}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Field Engineer (receives the material)</Label>
            <Select value={feUid} onValueChange={setFeUid}>
              <SelectTrigger disabled={saving}><SelectValue placeholder="Select a Field Engineer" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not assigned yet</SelectItem>
                {engineers.map((e) => <SelectItem key={e.uid} value={e.uid}>{e.displayName}{e.engineerCode ? ` (${e.engineerCode})` : ''}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {!boqTask && (
            <p className="rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
              This site has no Material Delivery task yet, so the warehouse will have no checklist to fill. Add the task first.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving || !warehouseId}>
              {saving ? 'Saving…' : order ? 'Save' : 'Create Dispatch Order'}
            </Button>
          </div>
        </div>
      ) : order ? (
        <div className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white px-3 py-3">
          <Truck className="mt-0.5 h-5 w-5 shrink-0 text-brand-blue" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-gray-900">From: {order.warehouseName}</p>
            <p className="text-xs text-gray-500">Field Engineer: {boqTask.assignedToName ?? 'Not assigned yet'}</p>
            {!order.released ? (
              <p className="text-xs font-medium text-amber-700">Not sent to the warehouse yet — open the BOQ checklist and Save.</p>
            ) : (
              <p className="text-xs font-medium text-green-700">
                ✓ Forwarded to the warehouse{order.dispatchDate ? ` · Dispatched ${new Date(order.dispatchDate + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ' · Awaiting dispatch'}
              </p>
            )}
            <p className="text-xs text-gray-400">Created {formatDate(order.createdAt)}{order.taskCode ? ` · ${order.taskCode}` : ''}</p>
          </div>
          {confirmDelete ? (
            <div className="flex flex-col items-end gap-1">
              <span className="text-xs text-gray-600">Delete this Dispatch Order?</span>
              <div className="flex gap-1">
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)} disabled={saving}>Keep</Button>
                <Button size="sm" className="bg-brand-red hover:bg-brand-red/90" onClick={remove} disabled={saving}>Delete</Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-1">
              <Button variant="outline" size="sm" onClick={startEdit}>Edit</Button>
              <Button variant="outline" size="sm" className="text-brand-red" onClick={() => setConfirmDelete(true)}>Delete</Button>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={startEdit}
          className="w-full rounded-lg border border-dashed border-gray-300 px-3 py-3 text-sm text-gray-500 hover:border-brand-blue hover:text-brand-blue"
        >
          + Create Dispatch Order (assign warehouse & Field Engineer)
        </button>
      )}
    </div>
  );
}

/**
 * "+ Additional DO" pop-up: the admin picks items (by entering a quantity) and
 * a warehouse. Creates a new Additional DO task, writes the quantities as
 * "Recommended by Project Manager", and creates its Dispatch Order — all in one go.
 */
function AdditionalDoDialog({ site, template, seq, onClose }: {
  site: Site; template: TaskTemplate; seq: number; onClose: () => void;
}) {
  const { currentUser } = useAuthStore();
  const { warehouses } = useWarehouses();
  const { addSiteTask } = useSiteActions();
  const { showToast } = useToast();
  const items = useDeliveryItems().filter((it) => !it.archived);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [warehouseId, setWarehouseId] = useState('');
  const [saving, setSaving] = useState(false);
  const { engineers } = useFieldEngineers();
  const [engineerId, setEngineerId] = useState('');

  async function create() {
    if (!currentUser) return;
    const picked = Object.entries(qty).filter(([, v]) => v.trim());
    if (picked.length === 0) { showToast('Enter a quantity for at least one item', 'error'); return; }
    const wh = warehouses.find((w) => w.id === warehouseId);
    if (!wh) { showToast('Select a warehouse', 'error'); return; }
    setSaving(true);
    try {
      // Same id / code addSiteTask gives the task.
      const nn = String(seq).padStart(2, '0');
      const safeKey = template.taskKey.split('/').join('_');
      const taskId = `${site.id}_${safeKey}${seq > 1 ? `_${nn}` : ''}`;
      const taskCode = `${site.siteCode}/${site.projectCode}/${template.taskKey.toUpperCase()}-${nn}`;
      if (!(await addSiteTask(site, template, seq))) throw new Error('That Additional DO already exists — try again');
      await saveDeliveryChecklist({ id: taskId, subtaskAnswers: {}, subtaskPhotos: {} },
        Object.fromEntries(picked.map(([k, v]) => [answerKey(k, 'modified'), v.trim()])), {}, {});
      await saveDispatchOrder({
        site: { id: site.id, siteCode: site.siteCode, siteName: site.siteName, city: site.city, projectName: site.projectName },
        task: { id: taskId, taskCode },
        warehouse: { id: wh.id, name: wh.name },
        siteRep: null,
        additional: true,
      }, currentUser.uid, true);
      // The FE does the receiving on this task, like Material Delivery.
      const fe = engineers.find((e) => e.uid === engineerId);
      if (fe) {
        await updateDoc(doc(db, 'siteTasks', taskId), {
          assignedTo: fe.uid, assignedToName: fe.displayName, assignedToCode: fe.engineerCode ?? null,
          updatedAt: serverTimestamp(),
        });
        await logAssignment({ id: taskId, taskCode, siteId: site.id, projectId: site.projectId }, fe, { uid: currentUser.uid, name: currentUser.name });
      }
      showToast('Additional DO created', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Additional DO</DialogTitle></DialogHeader>
        <p className="text-xs text-gray-500">Enter a quantity for each item to order. Items left blank are not ordered.</p>
        <div className="max-h-[50vh] overflow-y-auto rounded border border-gray-200"
          onWheel={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()}>
          {items.map((it, i) => (
            <label key={it.key} className="flex items-center gap-2 border-b border-gray-100 px-2 py-1.5 text-sm last:border-0">
              <span className="w-6 text-xs text-gray-400">{i + 1}.</span>
              <span className="flex-1">{it.label}</span>
              <input inputMode="decimal" className="h-8 w-20 rounded border border-gray-200 px-2 text-right text-sm"
                value={qty[it.key] ?? ''} placeholder="Qty" disabled={saving}
                onChange={(e) => setQty((q) => ({ ...q, [it.key]: e.target.value }))} />
              <span className="w-8 text-xs text-gray-500">{it.unit}</span>
            </label>
          ))}
        </div>
        <Label className="text-xs">Warehouse *</Label>
        <select className="h-9 rounded border border-gray-200 px-2 text-sm" value={warehouseId}
          onChange={(e) => setWarehouseId(e.target.value)} disabled={saving}>
          <option value="">Select warehouse</option>
          {warehouses.filter((w) => !w.archived).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <Label className="text-xs">Assign to Field Engineer</Label>
        <select className="h-9 rounded border border-gray-200 px-2 text-sm" value={engineerId}
          onChange={(e) => setEngineerId(e.target.value)} disabled={saving}>
          <option value="">Not assigned yet</option>
          {engineers.map((e) => <option key={e.uid} value={e.uid}>{e.displayName}{e.engineerCode ? ` (${e.engineerCode})` : ''}</option>)}
        </select>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={create} disabled={saving}>{saving ? 'Creating…' : 'Create DO'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
