import { useEffect, useSyncExternalStore } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/firebase/config';
import {
  getAllDeliveryItems, setDeliveryItems, subscribeDeliveryItems, type DeliveryItem,
} from '@/lib/materialDeliveryChecklist';

/** Re-renders the caller when the admin edits the BOQ checklist items. */
export function useDeliveryItems(): readonly DeliveryItem[] {
  return useSyncExternalStore(subscribeDeliveryItems, getAllDeliveryItems);
}

/** One listener per session (Layout): appConfig/global.deliveryItems → the item store. */
export function useDeliveryItemsListener() {
  useEffect(() => onSnapshot(
    doc(db, 'appConfig', 'global'),
    (snap) => setDeliveryItems((snap.data()?.['deliveryItems'] as DeliveryItem[] | undefined) ?? null),
    (err) => console.warn('[useDeliveryItemsListener] using default items:', err.message),
  ), []);
}
