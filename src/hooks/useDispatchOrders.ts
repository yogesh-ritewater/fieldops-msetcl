import { useEffect, useState } from 'react';
import {
  collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '@/firebase/config';
import type { DispatchOrder } from '@/types';

/**
 * Dispatch Orders — one per site, document id = siteId (firestore.rules look
 * the DO up by the task's siteId to authorise a warehouse user's writes).
 */

function mapDispatchOrder(id: string, x: DocumentData): DispatchOrder {
  return {
    id,
    siteId:        x['siteId'] ?? id,
    siteCode:      x['siteCode'] ?? '',
    siteName:      x['siteName'] ?? '',
    city:          x['city'] ?? null,
    projectName:   x['projectName'] ?? null,
    taskId:        x['taskId'] ?? null,
    taskCode:      x['taskCode'] ?? null,
    additional:    x['additional'] === true,
    warehouseId:   x['warehouseId'] ?? '',
    warehouseName: x['warehouseName'] ?? '',
    siteRepUid:    x['siteRepUid'] ?? null,
    siteRepName:   x['siteRepName'] ?? null,
    status:        x['status'] === 'received' ? 'received' : 'open',
    receivedAt:    x['receivedAt']?.toDate?.() ?? null,
    dispatchDate:  x['dispatchDate'] ?? null,
    dispatchNote:  x['dispatchNote'] ?? null,
    createdAt:     x['createdAt']?.toDate?.() ?? new Date(),
    createdBy:     x['createdBy'] ?? '',
    updatedAt:     x['updatedAt']?.toDate?.() ?? new Date(),
  };
}

/** The site's Dispatch Order, live (null when none yet). Admin/viewer screens. */
export function useSiteDispatchOrder(siteId: string | null | undefined) {
  const [result, setResult] = useState<{ siteId: string; order: DispatchOrder | null } | null>(null);
  useEffect(() => {
    if (!siteId) return;
    return onSnapshot(
      doc(db, 'dispatchOrders', siteId),
      (snap) => setResult({ siteId, order: snap.exists() ? mapDispatchOrder(snap.id, snap.data()) : null }),
      (err) => { console.error('[useSiteDispatchOrder] listener error:', err); setResult({ siteId, order: null }); },
    );
  }, [siteId]);
  const ready = !!siteId && result?.siteId === siteId;
  return { order: ready ? result.order : null, loading: !!siteId && !ready };
}

/**
 * A warehouse's Dispatch Orders, live. The query is constrained to the user's
 * own warehouseId — the shape firestore.rules can authorise for a warehouse user.
 */
export function useWarehouseDispatchOrders(warehouseId: string | null | undefined) {
  const [result, setResult] = useState<{ key: string; orders: DispatchOrder[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!warehouseId) return;
    return onSnapshot(
      query(collection(db, 'dispatchOrders'), where('warehouseId', '==', warehouseId)),
      (snap) => setResult({
        key: warehouseId,
        orders: snap.docs.map((d) => mapDispatchOrder(d.id, d.data()))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
        error: null,
      }),
      (err) => {
        console.error('[useWarehouseDispatchOrders] listener error:', err);
        setResult({ key: warehouseId, orders: [], error: err.message });
      },
    );
  }, [warehouseId]);
  const ready = !!warehouseId && result?.key === warehouseId;
  return {
    orders: ready ? result.orders : [],
    loading: !!warehouseId && !ready,
    error: ready ? result.error : null,
  };
}

export interface DispatchOrderInput {
  site: { id: string; siteCode: string; siteName: string; city?: string | null; projectName?: string | null };
  task: { id: string; taskCode: string };
  warehouse: { id: string; name: string };
  siteRep: { uid: string; name: string } | null;
  /** Additional DO — only the items the admin ordered (Modified by Admin qty) are dispatched. */
  additional: boolean;
}

/** Creates or updates the site's Dispatch Order. Admin-only (firestore.rules). */
export async function saveDispatchOrder(input: DispatchOrderInput, uid: string, isNew: boolean): Promise<void> {
  // Keyed by the BOQ task: one DO per task (Material Delivery + any Additional DO).
  await setDoc(doc(db, 'dispatchOrders', input.task.id), {
    siteId:        input.site.id,
    siteCode:      input.site.siteCode,
    siteName:      input.site.siteName,
    city:          input.site.city ?? null,
    projectName:   input.site.projectName ?? null,
    taskId:        input.task.id,
    taskCode:      input.task.taskCode,
    additional:    input.additional,
    warehouseId:   input.warehouse.id,
    warehouseName: input.warehouse.name,
    siteRepUid:    input.siteRep?.uid ?? null,
    siteRepName:   input.siteRep?.name ?? null,
    updatedAt:     serverTimestamp(),
    ...(isNew ? { createdAt: serverTimestamp(), createdBy: uid } : {}),
  }, { merge: true });
}

/** Deletes the site's Dispatch Order. Admin-only (firestore.rules). Checklist data on the task is kept. */
export async function deleteDispatchOrder(taskId: string): Promise<void> {
  await deleteDoc(doc(db, 'dispatchOrders', taskId));
}

/** The Site Representative's Dispatch Orders, live (query constrained to siteRepUid — rules-provable). */
export function useSiteRepDispatchOrders(uid: string | null | undefined) {
  const [result, setResult] = useState<{ key: string; orders: DispatchOrder[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(db, 'dispatchOrders'), where('siteRepUid', '==', uid)),
      (snap) => setResult({
        key: uid,
        orders: snap.docs.map((d) => mapDispatchOrder(d.id, d.data()))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
        error: null,
      }),
      (err) => { console.error('[useSiteRepDispatchOrders]', err); setResult({ key: uid, orders: [], error: err.message }); },
    );
  }, [uid]);
  const ready = !!uid && result?.key === uid;
  return { orders: ready ? result.orders : [], loading: !!uid && !ready, error: ready ? result.error : null };
}

/** Site Representative confirms the delivery received (rules allow only these fields). */
export async function submitDispatchReceived(orderId: string): Promise<void> {
  await updateDoc(doc(db, 'dispatchOrders', orderId), {
    status: 'received', receivedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
}

/** Warehouse sets the dispatch date on its own DO (firestore.rules allow only this field). */
export async function setDispatchDate(orderId: string, date: string | null, note: string | null = null): Promise<void> {
  await updateDoc(doc(db, 'dispatchOrders', orderId), { dispatchDate: date, dispatchNote: note, updatedAt: serverTimestamp() });
}
