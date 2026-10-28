import { useState } from 'react';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2, Warehouse as WarehouseIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useAuthStore } from '@/store/authStore';
import {
  useWarehouses, createWarehouse, updateWarehouse, setWarehouseArchived, deleteWarehouse,
  type WarehouseInput,
} from '@/hooks/useWarehouses';
import type { Warehouse } from '@/types';

const EMPTY: WarehouseInput = { name: '', code: '', city: '', state: 'Maharashtra', address: '' };

/**
 * Settings → Warehouses: the dispatch warehouses Warehouse users belong to and
 * Dispatch Orders are sent from. Any number, inside or outside Maharashtra.
 * Archive hides a warehouse from new assignments but keeps it on existing
 * users and Dispatch Orders.
 */
export function WarehousesSettings() {
  const { warehouses, loading } = useWarehouses();
  const { currentUser } = useAuthStore();
  const { showToast } = useToast();
  const [form, setForm] = useState<WarehouseInput | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Warehouse | null>(null);

  function openAdd() { setEditingId(null); setForm({ ...EMPTY }); }
  function openEdit(w: Warehouse) {
    setEditingId(w.id);
    setForm({ name: w.name, code: w.code ?? '', city: w.city ?? '', state: w.state ?? '', address: w.address ?? '' });
  }

  async function save() {
    if (!form || !currentUser) return;
    if (!form.name.trim()) { showToast('Enter the warehouse name', 'error'); return; }
    setSaving(true);
    try {
      if (editingId) await updateWarehouse(editingId, form);
      else await createWarehouse(form, currentUser.uid);
      showToast(editingId ? 'Warehouse updated' : 'Warehouse added', 'success');
      setForm(null);
      setEditingId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save the warehouse', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function run(action: () => Promise<void>, ok: string) {
    try { await action(); showToast(ok, 'success'); } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  }

  const field = (key: keyof WarehouseInput, label: string, placeholder?: string) => (
    <label className="flex flex-col gap-1 text-xs text-gray-600">
      {label}
      <Input
        value={form?.[key] ?? ''}
        onChange={(e) => setForm((f) => (f ? { ...f, [key]: e.target.value } : f))}
        placeholder={placeholder}
        disabled={saving}
      />
    </label>
  );

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">Warehouses</h3>
          <p className="text-sm text-gray-500">
            Dispatch warehouses. Warehouse users belong to one, and each site&apos;s Dispatch Order is sent from one.
          </p>
        </div>
        {!form && (
          <Button size="sm" onClick={openAdd}><Plus className="mr-1 h-4 w-4" /> Add warehouse</Button>
        )}
      </div>

      {form && (
        <div className="mb-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {field('name', 'Name *', 'e.g. Pune Central Warehouse')}
            {field('code', 'Code', 'e.g. PUN-01')}
            {field('city', 'City')}
            {field('state', 'State')}
            <div className="sm:col-span-2">{field('address', 'Address')}</div>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => { setForm(null); setEditingId(null); }} disabled={saving}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save' : 'Add'}</Button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="py-4 text-center text-sm text-gray-400">Loading…</p>
      ) : warehouses.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-400">No warehouses yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {warehouses.map((w) => (
            <li key={w.id} className="flex items-center gap-3 py-2">
              <WarehouseIcon className="h-4 w-4 shrink-0 text-gray-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">
                  {w.name}
                  {w.code && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-px text-[10px] font-medium text-gray-600">{w.code}</span>}
                  {w.archived && <span className="ml-1.5 rounded bg-gray-200 px-1.5 py-px text-[10px] font-medium text-gray-600">Archived</span>}
                </p>
                <p className="truncate text-xs text-gray-500">{[w.city, w.state].filter(Boolean).join(', ') || '—'}</p>
              </div>
              <button type="button" title="Edit" onClick={() => openEdit(w)} className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={w.archived ? 'Restore' : 'Archive'}
                onClick={() => run(() => setWarehouseArchived(w.id, !w.archived), w.archived ? 'Warehouse restored' : 'Warehouse archived')}
                className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                {w.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              </button>
              {confirmDelete?.id === w.id ? (
                <span className="flex items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => setConfirmDelete(null)}>Keep</Button>
                  <Button
                    size="sm"
                    className="bg-brand-red hover:bg-brand-red/90"
                    onClick={() => { setConfirmDelete(null); void run(() => deleteWarehouse(w.id), 'Warehouse deleted'); }}
                  >
                    Delete
                  </Button>
                </span>
              ) : (
                <button type="button" title="Delete" onClick={() => setConfirmDelete(w)} className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-brand-red">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
