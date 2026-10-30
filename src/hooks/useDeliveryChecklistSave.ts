import { doc, updateDoc, FieldPath, deleteField, serverTimestamp } from 'firebase/firestore';
import { db } from '@/firebase/config';
import { getDeliveryItems, answerKey, isDeliveryKey, SIGNED_PHOTOS_KEY, SIGNED_PDFS_KEY } from '@/lib/materialDeliveryChecklist';
import type { SiteTask } from '@/types';

/**
 * Saves the BOQ checklist from the admin's task panel.
 *
 * Writes ONLY the checklist cells that changed, each by its own field path
 * (subtaskAnswers.<key>, subtaskPhotos.<key>) — never the whole maps — so the
 * task's existing checklist answers, photos, status and assignment are left
 * exactly as they are. Admin-only, like every other write from that panel
 * (the rules' admin branch on siteTasks has no field fence).
 *
 * Also snapshots "Required as per Survey" onto the task the first time, so the
 * figure is kept even if the survey changes later.
 */
export async function saveDeliveryChecklist(
  task: Pick<SiteTask, 'id' | 'subtaskAnswers' | 'subtaskPhotos'>,
  answers: Record<string, string>,
  photos: Record<string, string[]>,
  surveyQty: Record<string, string | null>,
): Promise<number> {
  const writes: unknown[] = [];
  const storedAnswers = task.subtaskAnswers ?? {};
  const storedPhotos = task.subtaskPhotos ?? {};

  const next = { ...answers };
  for (const item of getDeliveryItems()) {
    const k = answerKey(item.key, 'survey');
    const q = surveyQty[item.key];
    if (!next[k] && q != null) next[k] = q;
  }

  for (const [k, raw] of Object.entries(next)) {
    if (!isDeliveryKey(k)) continue;
    const v = (raw ?? '').trim();
    const before = storedAnswers[k]?.value ?? '';
    if (v === before) continue;
    writes.push(new FieldPath('subtaskAnswers', k), v ? { value: v, type: 'text' } : deleteField());
  }
  for (const [k, urls] of Object.entries(photos)) {
    if (!isDeliveryKey(k)) continue;
    if (JSON.stringify(urls ?? []) === JSON.stringify(storedPhotos[k] ?? [])) continue;
    writes.push(new FieldPath('subtaskPhotos', k), urls?.length ? urls : deleteField());
  }
  if (writes.length === 0) return 0;

  const [first, firstValue, ...rest] = writes;
  await updateDoc(
    doc(db, 'siteTasks', task.id),
    first as FieldPath, firstValue,
    ...rest, 'updatedAt', serverTimestamp(),
  );
  return writes.length / 2;
}

/**
 * Warehouse user's save: ONLY the Warehouse Quantity and Remarks cells that
 * changed — the exact fields firestore.rules let a warehouse user write on its
 * Dispatch Order's task. Nothing else (no photos, no survey snapshot).
 */
export async function saveWarehouseCells(
  task: Pick<SiteTask, 'id' | 'subtaskAnswers'>,
  answers: Record<string, string>,
): Promise<number> {
  const stored = task.subtaskAnswers ?? {};
  const writes: unknown[] = [];
  for (const item of getDeliveryItems()) {
    for (const field of ['warehouse', 'remarks', 'remarksLog'] as const) {
      const k = answerKey(item.key, field);
      const v = (answers[k] ?? '').trim();
      if (v === (stored[k]?.value ?? '')) continue;
      writes.push(new FieldPath('subtaskAnswers', k), v ? { value: v, type: 'text' } : deleteField());
    }
  }
  if (writes.length === 0) return 0;
  const [first, firstValue, ...rest] = writes;
  await updateDoc(doc(db, 'siteTasks', task.id), first as FieldPath, firstValue, ...rest, 'updatedAt', serverTimestamp());
  return writes.length / 2;
}

/**
 * FE saves need the task in an engineer-writable status (firestore.rules:
 * in_progress / pending_approval / blocked). A fresh task is 'pending', so the
 * FE's first BOQ save moves it to In Progress in the same write.
 */
export async function saveFieldDeliveryChecklist(
  task: Pick<SiteTask, 'id' | 'status' | 'subtaskAnswers' | 'subtaskPhotos'>,
  answers: Record<string, string>,
  photos: Record<string, string[]>,
): Promise<number> {
  if (!['in_progress', 'pending_approval', 'blocked'].includes(task.status)) {
    await updateDoc(doc(db, 'siteTasks', task.id), { status: 'in_progress', updatedAt: serverTimestamp() });
  }
  return saveDeliveryChecklist(task, answers, photos, {});
}

/**
 * A new Dispatch Order starts a fresh delivery: clears the previous round's
 * warehouse / received / serial / remarks cells, item photos and signed copy.
 * Survey and Recommended-by-Project-Manager quantities are kept. Admin only.
 */
export async function clearDeliveryProgress(task: Pick<SiteTask, 'id' | 'subtaskAnswers' | 'subtaskPhotos'>): Promise<void> {
  const writes: unknown[] = [];
  // Only the survey snapshot is kept; PM / warehouse / received start blank.
  const keep = (k: string) => k.endsWith(':survey');
  for (const k of Object.keys(task.subtaskAnswers ?? {})) {
    if (isDeliveryKey(k) && !keep(k)) writes.push(new FieldPath('subtaskAnswers', k), deleteField());
  }
  for (const k of Object.keys(task.subtaskPhotos ?? {})) {
    if (isDeliveryKey(k) || k === SIGNED_PHOTOS_KEY || k === SIGNED_PDFS_KEY) writes.push(new FieldPath('subtaskPhotos', k), deleteField());
  }
  if (writes.length === 0) return;
  const [first, firstValue, ...rest] = writes;
  await updateDoc(doc(db, 'siteTasks', task.id), first as FieldPath, firstValue, ...rest, 'updatedAt', serverTimestamp());
}
