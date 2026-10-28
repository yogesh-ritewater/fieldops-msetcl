import { useEffect, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc,
} from 'firebase/firestore';
import { db } from '@/firebase/config';
import type { Warehouse } from '@/types';

/**
 * Dispatch warehouses (Settings → Warehouses). Small collection, so each
 * screen that needs it opens its own listener — no session store.
 * Read by every signed-in role; written by admins only (firestore.rules).
 */
export function useWarehouses() {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => onSnapshot(
    collection(db, 'warehouses'),
    (snap) => {
      setWarehouses(snap.docs.map((d) => {
        const x = d.data();
        return {
          id:        d.id,
          name:      x['name'] ?? '',
          code:      x['code'] ?? null,
          city:      x['city'] ?? null,
          state:     x['state'] ?? null,
          address:   x['address'] ?? null,
          archived:  x['archived'] ?? false,
          createdAt: x['createdAt']?.toDate?.() ?? new Date(),
          updatedAt: x['updatedAt']?.toDate?.() ?? new Date(),
        } satisfies Warehouse;
      }).sort((a, b) => a.name.localeCompare(b.name)));
      setLoading(false);
    },
    (err) => { console.error('[useWarehouses] listener error:', err); setLoading(false); },
  ), []);

  return { warehouses, loading };
}

export interface WarehouseInput {
  name: string;
  code: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
}

const clean = (v: string | null) => (v ?? '').trim() || null;

/** Admin-only writes (rules enforce it; these just shape the data). */
export async function createWarehouse(input: WarehouseInput, uid: string): Promise<void> {
  if (!input.name.trim()) throw new Error('Warehouse name is required');
  await addDoc(collection(db, 'warehouses'), {
    name: input.name.trim(),
    code: clean(input.code)?.toUpperCase() ?? null,
    city: clean(input.city),
    state: clean(input.state),
    address: clean(input.address),
    archived: false,
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export async function updateWarehouse(id: string, input: WarehouseInput): Promise<void> {
  if (!input.name.trim()) throw new Error('Warehouse name is required');
  await updateDoc(doc(db, 'warehouses', id), {
    name: input.name.trim(),
    code: clean(input.code)?.toUpperCase() ?? null,
    city: clean(input.city),
    state: clean(input.state),
    address: clean(input.address),
    updatedAt: serverTimestamp(),
  });
}

export async function setWarehouseArchived(id: string, archived: boolean): Promise<void> {
  await updateDoc(doc(db, 'warehouses', id), { archived, updatedAt: serverTimestamp() });
}

export async function deleteWarehouse(id: string): Promise<void> {
  await deleteDoc(doc(db, 'warehouses', id));
}
