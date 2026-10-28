import { useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { db } from '@/firebase/config';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useDeliveryItems } from '@/hooks/useDeliveryItems';
import { SUPPLY_BOQ_MASTER } from '@/lib/boqMaster';
import { SPARE_ITEM_KEYS, type DeliveryItem } from '@/lib/materialDeliveryChecklist';

const input = 'h-8 w-full rounded border border-gray-200 px-2 text-sm';

/**
 * Settings → BOQ checklist items (admin). Edits the rows of the Material
 * Delivery checklist; saved to appConfig/global.deliveryItems.
 * Items are archived, never deleted, so data already filled under them stays.
 * New items take a spare key (x1..x32) that firestore.rules already allow.
 */
export function DeliveryItemsSettings() {
  const saved = useDeliveryItems();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<DeliveryItem[] | null>(null);
  const [saving, setSaving] = useState(false);
  const items = draft ?? [...saved];

  const update = (i: number, patch: Partial<DeliveryItem>) =>
    setDraft(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, by: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x);
    setDraft(next);
  };
  // New item is filled in a pop-up, then added to the list (saved with Save).
  const [newItem, setNewItem] = useState<DeliveryItem | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  function add() {
    const free = SPARE_ITEM_KEYS.find((k) => !items.some((it) => it.key === k));
    if (!free) { showToast('Item limit reached (32 added items)', 'error'); return; }
    setNewItem({ key: free, label: '', unit: 'No.', fixedQty: '', serial: 'none' });
  }
  function confirmAdd() {
    if (!newItem?.label.trim()) { showToast('Enter the item name', 'error'); return; }
    setDraft([...items, { ...newItem, label: newItem.label.trim() }]);
    setNewItem(null);
  }
  // Removing an item only drops it from the list; values already filled on
  // sites stay on those tasks (hidden), so nothing is lost.
  const remove = (key: string) => { setDraft(items.filter((it) => it.key !== key)); setConfirmDel(null); };
  async function save() {
    if (items.some((it) => !it.label.trim())) { showToast('Every item needs a name', 'error'); return; }
    setSaving(true);
    try {
      // Drop undefined fields — Firestore rejects them.
      const clean = items.map((it) => JSON.parse(JSON.stringify({ ...it, label: it.label.trim() })) as DeliveryItem);
      await setDoc(doc(db, 'appConfig', 'global'), { deliveryItems: clean }, { merge: true });
      showToast('BOQ checklist items saved', 'success');
      setDraft(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-gray-900">BOQ checklist items</h3>
          <p className="text-sm text-gray-500">Rows of the Material Delivery checklist and its PDF.</p>
        </div>
        <Button size="sm" variant="outline" onClick={add}><Plus className="mr-1 h-4 w-4" /> Add item</Button>
      </div>

      <div className="flex flex-col gap-2">
        {items.map((it, i) => (
          <div key={it.key} className={`grid grid-cols-12 items-center gap-1.5 rounded-lg border p-2 ${it.archived ? 'border-dashed bg-gray-50 opacity-60' : 'border-gray-200'}`}>
            <span className="col-span-12 text-xs text-gray-400 sm:col-span-1">{i + 1}.</span>
            <input className={`${input} col-span-12 sm:col-span-4`} value={it.label} placeholder="Item name"
              onChange={(e) => update(i, { label: e.target.value })} />
            <select className={`${input} col-span-4 sm:col-span-1`} value={it.unit}
              onChange={(e) => update(i, { unit: e.target.value as DeliveryItem['unit'] })}>
              <option>No.</option><option>Mtr.</option><option>Roll</option>
            </select>
            <select className={`${input} col-span-8 sm:col-span-3`} value={it.boqKey ?? '__fixed'}
              onChange={(e) => update(i, e.target.value === '__fixed'
                ? { boqKey: undefined, fixedQty: it.fixedQty ?? '' }
                : { boqKey: e.target.value, fixedQty: undefined })}>
              <option value="__fixed">Fixed quantity</option>
              {SUPPLY_BOQ_MASTER.map((b) => <option key={b.itemKey} value={b.itemKey}>Survey: {b.item}</option>)}
            </select>
            {!it.boqKey && (
              <input className={`${input} col-span-4 sm:col-span-1`} value={it.fixedQty ?? ''} placeholder="Qty"
                onChange={(e) => update(i, { fixedQty: e.target.value })} />
            )}
            <select className={`${input} col-span-6 ${it.boqKey ? 'sm:col-span-2' : 'sm:col-span-1'}`} value={it.serial}
              onChange={(e) => update(i, { serial: e.target.value as DeliveryItem['serial'] })}>
              <option value="required">Serial required</option>
              <option value="optional">Serial optional</option>
              <option value="none">No serial</option>
            </select>
            <div className="col-span-12 flex justify-end gap-1 sm:col-span-1">
              {confirmDel === it.key ? (
                <button type="button" onClick={() => remove(it.key)} className="rounded bg-brand-red px-1.5 text-xs text-white">Delete?</button>
              ) : (
                <button type="button" title="Delete" onClick={() => setConfirmDel(it.key)} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-brand-red"><Trash2 className="h-4 w-4" /></button>
              )}
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
              <button type="button" disabled={i === items.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
            </div>
            <label className="col-span-12 flex items-center gap-1.5 text-xs text-gray-500">
              <input type="checkbox" checked={!!it.archived} onChange={(e) => update(i, { archived: e.target.checked })} />
              Archived (hidden from the checklist and PDF)
            </label>
          </div>
        ))}
      </div>

      <Dialog open={!!newItem} onOpenChange={(o) => { if (!o) setNewItem(null); }}>
        <DialogContent className="max-w-sm" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Add BOQ item</DialogTitle></DialogHeader>
          {newItem && (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs text-gray-600">Item name *
                <input className={input} value={newItem.label} autoFocus onChange={(e) => setNewItem({ ...newItem, label: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-gray-600">Unit
                <select className={input} value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value as DeliveryItem['unit'] })}>
                  <option>No.</option><option>Mtr.</option><option>Roll</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-gray-600">Quantity from
                <select className={input} value={newItem.boqKey ?? '__fixed'} onChange={(e) => setNewItem(e.target.value === '__fixed'
                  ? { ...newItem, boqKey: undefined, fixedQty: '' } : { ...newItem, boqKey: e.target.value, fixedQty: undefined })}>
                  <option value="__fixed">Fixed quantity</option>
                  {SUPPLY_BOQ_MASTER.map((b) => <option key={b.itemKey} value={b.itemKey}>Survey: {b.item}</option>)}
                </select>
              </label>
              {!newItem.boqKey && (
                <label className="flex flex-col gap-1 text-xs text-gray-600">Fixed quantity
                  <input className={input} value={newItem.fixedQty ?? ''} onChange={(e) => setNewItem({ ...newItem, fixedQty: e.target.value })} />
                </label>
              )}
              <label className="flex flex-col gap-1 text-xs text-gray-600">Serial No.
                <select className={input} value={newItem.serial} onChange={(e) => setNewItem({ ...newItem, serial: e.target.value as DeliveryItem['serial'] })}>
                  <option value="required">Required</option><option value="optional">Optional</option><option value="none">Not required</option>
                </select>
              </label>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setNewItem(null)}>Cancel</Button>
                <Button size="sm" onClick={confirmAdd}>Add</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {draft && (
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      )}
    </section>
  );
}
