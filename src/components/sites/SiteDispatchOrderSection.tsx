import { useState } from 'react';
import { Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { useAuthStore } from '@/store/authStore';
import { useUserStore } from '@/store/userStore';
import { useWarehouses } from '@/hooks/useWarehouses';
import { deleteDispatchOrder, saveDispatchOrder, useSiteDispatchOrder } from '@/hooks/useDispatchOrders';
import { useSiteActions } from '@/hooks/useSiteActions';
import { useSiteSurveyBoq } from '@/hooks/useSiteSurveyBoq';
import { saveDeliveryChecklist } from '@/hooks/useDeliveryChecklistSave';
import { ADDITIONAL_DO_TEMPLATE, deliveryChecklistEnabled, isMaterialDeliveryTask } from '@/lib/materialDeliveryChecklist';
import { formatDate } from '@/lib/taskUtils';
import type { Site, SiteTask, TaskTemplate } from '@/types';

const NONE = '__none__';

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
  const { addSiteTask } = useSiteActions();
  const { showToast } = useToast();
  const [adding, setAdding] = useState(false);
  // The admin's Additional DO task type: BOQ checklist on, not Material Delivery.
  const addlTemplate = templates.find((tp) => deliveryChecklistEnabled(tp)
    && !isMaterialDeliveryTask({ taskKey: tp.taskKey, taskLabel: tp.label })) ?? ADDITIONAL_DO_TEMPLATE;
  const addlCount = addlTemplate ? siteTasks.filter((t) => t.taskKey === addlTemplate.taskKey).length : 0;
  async function addAdditional() {
    if (!addlTemplate) return;
    setAdding(true);
    try {
      const ok = await addSiteTask(site, addlTemplate, addlCount + 1);
      showToast(ok ? addlTemplate.label + ' added' : 'Already added — try again', ok ? 'success' : 'error');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add', 'error');
    } finally {
      setAdding(false);
    }
  }
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Dispatch Orders</h4>
        {boqTasks.length > 0 && addlTemplate && (
          <Button size="sm" variant="outline" onClick={addAdditional} disabled={adding}>
            {adding ? 'Adding…' : '+ ' + addlTemplate.label}
          </Button>
        )}
      </div>
      {boqTasks.length === 0 ? (
        <p className="text-xs text-gray-400">Add a Material Delivery (or Additional DO) task to create a Dispatch Order.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {boqTasks.map((t) => <DispatchOrderCard key={t.id} site={site} boqTask={t} />)}
        </div>
      )}
    </section>
  );
}

function DispatchOrderCard({ site, boqTask }: { site: Site; boqTask: SiteTask }) {
  const { currentUser } = useAuthStore();
  const { users } = useUserStore();
  const { warehouses } = useWarehouses();
  const { showToast } = useToast();
  const { order, loading } = useSiteDispatchOrder(boqTask.id);

  const [editing, setEditing] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [siteRepUid, setSiteRepUid] = useState(NONE);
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

  const siteReps = users.filter((u) => u.role === 'site_rep' && u.active);
  const warehouseOptions = warehouses.filter((w) => !w.archived || w.id === order?.warehouseId);

  function startEdit() {
    setWarehouseId(order?.warehouseId ?? '');
    setSiteRepUid(order?.siteRepUid ?? NONE);
    setEditing(true);
  }

  async function save() {
    if (!currentUser) return;
    const wh = warehouses.find((w) => w.id === warehouseId);
    if (!wh) { showToast('Select a warehouse', 'error'); return; }
    const rep = siteReps.find((u) => u.id === siteRepUid);
    setSaving(true);
    try {
      await saveDispatchOrder({
        site: { id: site.id, siteCode: site.siteCode, siteName: site.siteName, city: site.city, projectName: site.projectName },
        task: { id: boqTask.id, taskCode: boqTask.taskCode },
        warehouse: { id: wh.id, name: wh.name },
        siteRep: rep ? { uid: rep.id, name: rep.name } : null,
        additional: !isMaterialDeliveryTask(boqTask),
      }, currentUser.uid, !order);
      // Copy the survey quantities onto the checklist (only cells not yet set).
      if (boqTask && !survey.loading) {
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
            <Label>Site Representative</Label>
            <Select value={siteRepUid} onValueChange={setSiteRepUid}>
              <SelectTrigger disabled={saving}><SelectValue placeholder="Select a Site Representative" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not assigned yet</SelectItem>
                {siteReps.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {siteReps.length === 0 && (
              <p className="text-xs text-gray-400">No Site Representative accounts yet — add one in Engineers → Add User.</p>
            )}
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
            <p className="text-xs text-gray-500">Site Representative: {order.siteRepName ?? 'Not assigned yet'}</p>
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
          + Create Dispatch Order (assign warehouse & Site Representative)
        </button>
      )}
    </div>
  );
}
