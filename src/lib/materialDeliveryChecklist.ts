/**
 * Material Delivery checklist — "Bill of Quantity (As per Survey)".
 *
 * Shown inside the Material Delivery site task only. Each row is one item the
 * engineer receives on site: dispatched quantity (from the substation's survey
 * BOQ), received quantity, serial number, photos and remarks.
 *
 * STORAGE: every cell lives in the task's EXISTING maps, under its own key —
 * answers in subtaskAnswers (`dl:<item>:received`, …) and photos in
 * subtaskPhotos (`dl:<item>`). So saving, the offline queue, photo uploads and
 * the Firestore rules all work unchanged; nothing about other tasks changes.
 */
import type { SiteTask, SurveyReport, TaskTemplate } from '@/types';

export type SerialRule = 'required' | 'optional' | 'none';

export interface DeliveryItem {
  key:   string;
  label: string;
  unit:  'No.' | 'Mtr.' | 'Roll';
  /** Survey BOQ itemKey the dispatched quantity is read from. */
  boqKey?: string;
  /** Fixed dispatched quantity, for items the survey BOQ does not carry. */
  fixedQty?: string;
  serial: SerialRule;
  /** Hidden from the checklist (kept so data already filled under it is not orphaned). */
  archived?: boolean;
}

/** The original 18 rows — used until an admin edits the list in Settings. */
export const DEFAULT_DELIVERY_ITEMS: readonly DeliveryItem[] = [
  { key: 'rtu',            label: 'Station RTU',                                unit: 'No.',  boqKey: 'rtu',                  serial: 'required' },
  { key: 'router',         label: 'Router',                                     unit: 'No.',  boqKey: 'router',               serial: 'required' },
  { key: 'gpsClock',       label: 'GPS clock + antenna',                        unit: 'No.',  boqKey: 'gpsClock',             serial: 'required' },
  { key: 'switch10',       label: 'Managed Ethernet Switch (10-port)',          unit: 'No.',  boqKey: 'ethSwitch10Port',      serial: 'required' },
  { key: 'switch16',       label: 'Managed Ethernet Switch (16-port)',          unit: 'No.',  boqKey: 'ethSwitch16Port',      serial: 'required' },
  { key: 'networkPanel',   label: 'Network Panel',                              unit: 'No.',  boqKey: 'networkingPanel',      serial: 'optional' },
  // The survey BOQ dropped the licence line, so it is a fixed 1 here.
  { key: 'licence',        label: 'RTU/FRTU configuration-tool licence',        unit: 'No.',  fixedQty: '1',                  serial: 'none' },
  { key: 'frtu',           label: 'FRTU',                                       unit: 'No.',  boqKey: 'frtuRemoteIo',         serial: 'required' },
  { key: 'mfm',            label: 'Multi-Function Meter (MFM)',                 unit: 'No.',  boqKey: 'mfm',                  serial: 'required' },
  { key: 'cmr',            label: 'Contact Multiplying Relay (CMR, DIN-rail)',  unit: 'No.',  boqKey: 'cmrDinRail',           serial: 'none' },
  { key: 'tpt',            label: 'Tap Position Transducer (TPI/TPT)',          unit: 'No.',  boqKey: 'tapPositionTransducer', serial: 'required' },
  { key: 'cat6',           label: 'CAT6 cable',                                 unit: 'Mtr.', boqKey: 'cat6Cable',            serial: 'none' },
  { key: 'powerCable',     label: 'Power cable',                                unit: 'Mtr.', boqKey: 'powerSupplyCable',     serial: 'none' },
  { key: 'cableTie',       label: 'Cable Tie 300MM',                            unit: 'No.',  fixedQty: '15',                 serial: 'none' },
  { key: 'cableRed',       label: 'Cable Red',                                  unit: 'Mtr.', fixedQty: '200',                serial: 'none' },
  { key: 'cableYellow',    label: 'Cable Yellow',                               unit: 'Mtr.', fixedQty: '200',                serial: 'none' },
  { key: 'cableBlue',      label: 'Cable Blue',                                 unit: 'Mtr.', fixedQty: '200',                serial: 'none' },
  { key: 'cableBlack',     label: 'Cable Black',                                unit: 'Mtr.', fixedQty: '200',                serial: 'none' },
];

// ─── Current item list ───────────────────────────────────────────────────────
// Admin-editable (Settings → BOQ checklist items), stored in appConfig/global
// .deliveryItems and pushed here by DeliveryItemsListener (Layout). Falls back
// to the defaults until one is saved. Keys of the 18 defaults never change; new
// items take spare slots x1..x32 — the only keys firestore.rules let a warehouse
// user write (warehouseCellKeys), so no rules change is needed to add items.
let current: readonly DeliveryItem[] = DEFAULT_DELIVERY_ITEMS;
const subscribers = new Set<() => void>();
export const SPARE_ITEM_KEYS = Array.from({ length: 32 }, (_, i) => 'x' + (i + 1));
/** All items, archived included (for the Settings editor). */
export const getAllDeliveryItems = () => current;
/** Active items, in order — what the checklist, PDF and validation use. */
export const getDeliveryItems = () => current.filter((i) => !i.archived);
export function setDeliveryItems(items: readonly DeliveryItem[] | null | undefined) {
  current = items && items.length ? items : DEFAULT_DELIVERY_ITEMS;
  subscribers.forEach((fn) => fn());
}
export function subscribeDeliveryItems(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}

// ─── Storage keys ────────────────────────────────────────────────────────────

const PREFIX = 'dl:';
/**
 * Cells per item, and who fills them:
 *   survey    — Required as per Survey (snapshot of the survey BOQ, saved with the task)
 *   modified  — Recommended by Project Manager      (admin)
 *   warehouse — Warehouse Quantity     (admin)
 *   received / serial / remarks        (field engineer; photos under photoKey)
 */
export type DeliveryField = 'survey' | 'modified' | 'warehouse' | 'received' | 'serial' | 'remarks' | 'remarksLog';
/** Cells only an admin writes — the field engineer's save carries them through untouched. */
export const ADMIN_FIELDS: readonly DeliveryField[] = ['modified', 'warehouse'];
export const isAdminKey = (k: string) => ADMIN_FIELDS.some((f) => k.endsWith(':' + f));
export const answerKey = (item: string, field: DeliveryField) => `${PREFIX}${item}:${field}`;
export const photoKey  = (item: string) => `${PREFIX}${item}`;
export const isDeliveryKey = (k: string) => k.startsWith(PREFIX);
/** Signed delivery confirmation (the printed BOQ signed by the Substation In-charge). */
export const SIGNED_PHOTOS_KEY = `${PREFIX}signed`;
export const SIGNED_PDFS_KEY   = `${PREFIX}signedPdf`;

/** Only the Material Delivery task gets the checklist (matched by name or key). */
export function isMaterialDeliveryTask(task: Pick<SiteTask, 'taskKey' | 'taskLabel'>): boolean {
  const norm = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return norm(task.taskLabel) === 'materialdelivery' || norm(task.taskKey) === 'matdel';
}

/** Whether a task type shows Dispatch Orders: the project setting, else Material Delivery only. */
export function dispatchOrdersEnabled(
  template: Pick<TaskTemplate, 'dispatchOrders'> | null | undefined,
  task: Pick<SiteTask, 'taskKey' | 'taskLabel'>,
): boolean {
  if (typeof template?.dispatchOrders === 'boolean') return template.dispatchOrders;
  return isMaterialDeliveryTask(task);
}

/** Built-in Additional DO task type, used when the project has none of its own. */
export const ADDITIONAL_DO_TEMPLATE: TaskTemplate = {
  taskKey: 'adddo', label: 'Additional DO', colour: '#7c3aed', sortOrder: 999, subtasks: [], deliveryChecklist: true,
};
export function isAdditionalDoTask(task: Pick<SiteTask, 'taskKey'>): boolean {
  return task.taskKey === ADDITIONAL_DO_TEMPLATE.taskKey;
}


/**
 * Whether a task type shows the checklist: the admin's setting on the task
 * type when set; otherwise on for Material Delivery only (the default, so it
 * works before anyone touches the setting).
 */
export function deliveryChecklistEnabled(
  template: Pick<TaskTemplate, 'taskKey' | 'label' | 'deliveryChecklist'> | null | undefined,
  task?: Pick<SiteTask, 'taskKey' | 'taskLabel'>,
): boolean {
  if (task && isAdditionalDoTask(task)) return true;
  if (typeof template?.deliveryChecklist === 'boolean') return template.deliveryChecklist;
  if (template) return isMaterialDeliveryTask({ taskKey: template.taskKey, taskLabel: template.label });
  return task ? isMaterialDeliveryTask(task) : false;
}

// ─── Required as per Survey ─────────────────────────────────────────────────────

/**
 * Required-as-per-survey quantity per item: the survey BOQ's "required to supply" (an item
 * marked not applicable is 0), or the fixed amount. Null when the survey has
 * no figure for it.
 */
export function surveyQuantities(survey: SurveyReport | null): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const item of getDeliveryItems()) {
    if (item.fixedQty) { out[item.key] = item.fixedQty; continue; }
    const line = survey?.boqSupply?.find((l) => l.itemKey === item.boqKey);
    out[item.key] = !line ? null
      : line.notApplicable ? '0'
      : line.requiredToSupply != null ? String(line.requiredToSupply)
      : null;
  }
  return out;
}

// ─── Validation ──────────────────────────────────────────────────────────────

/** Rows the field engineer has fully completed (received + required serial + photo). */
export function completedRows(
  answers: Record<string, string | undefined>,
  photos: Record<string, string[] | undefined>,
  photoRequired = true,
  /** FE receive form: serial optional (photo still required). */
  serialRequired = photoRequired,
): number {
  return getDeliveryItems().filter((item) =>
    !!answers[answerKey(item.key, 'received')]?.trim()
    && (!serialRequired || item.serial !== 'required' || !!answers[answerKey(item.key, 'serial')]?.trim())
    && (!photoRequired || !!photos[photoKey(item.key)]?.length)).length;
}

/** What still blocks "Submit for Approval" — one message per missing cell. */
export function missingDeliveryCells(
  answers: Record<string, string | undefined>,
  photos: Record<string, string[] | undefined>,
  photoRequired = true,
): string[] {
  const missing: string[] = [];
  getDeliveryItems().forEach((item, i) => {
    const row = `${i + 1}. ${item.label}`;
    if (!answers[answerKey(item.key, 'received')]?.trim()) missing.push(`${row}: received quantity`);
    if (photoRequired && item.serial === 'required' && !answers[answerKey(item.key, 'serial')]?.trim()) missing.push(`${row}: serial no.`);
    if (photoRequired && !(photos[photoKey(item.key)]?.length)) missing.push(`${row}: photo`);
  });
  return missing;
}

/** True when a task holds any checklist data — decides whether read-only views show the table. */
export function hasDeliveryData(task: Pick<SiteTask, 'subtaskAnswers' | 'subtaskPhotos'>): boolean {
  return Object.keys(task.subtaskAnswers ?? {}).some(isDeliveryKey)
    || Object.keys(task.subtaskPhotos ?? {}).some(isDeliveryKey);
}

// ── Remarks history ─────────────────────────────────────────────────────────
// Admin, warehouse and FE can each add a remark. 'remarks' always holds the
// latest one (what the PDF prints); 'remarksLog' keeps them all as JSON.
export type RemarkRole = 'admin' | 'warehouse' | 'fe';
export interface RemarkEntry { by: string; role: RemarkRole; at: number; text: string }
export const REMARK_ROLE_LABEL: Record<RemarkRole, string> = { admin: 'Admin', warehouse: 'Warehouse', fe: 'Field Engineer' };

export function readRemarks(answers: Record<string, string | undefined>, item: string): RemarkEntry[] {
  try {
    const log = JSON.parse(answers[answerKey(item, 'remarksLog')] ?? '[]') as RemarkEntry[];
    if (Array.isArray(log) && log.length) return log;
  } catch { /* fall through */ }
  // Remark written before the history existed.
  const old = (answers[answerKey(item, 'remarks')] ?? '').trim();
  return old ? [{ by: '', role: 'admin', at: 0, text: old }] : [];
}

/** The answers patch that adds one remark: appends to the log and makes it the latest. */
export function addRemark(
  answers: Record<string, string | undefined>, item: string, role: RemarkRole, by: string, text: string,
): Record<string, string> {
  const log = [...readRemarks(answers, item), { by, role, at: Date.now(), text: text.trim() }];
  return { [answerKey(item, 'remarks')]: text.trim(), [answerKey(item, 'remarksLog')]: JSON.stringify(log) };
}

/** For screens that edit 'remarks' directly: log each remark that changed vs. what is stored. */
export function logChangedRemarks(
  stored: Record<string, string | undefined>, answers: Record<string, string>, role: RemarkRole, by: string,
): Record<string, string> {
  const next = { ...answers };
  for (const item of getDeliveryItems()) {
    const k = answerKey(item.key, 'remarks');
    const v = (answers[k] ?? '').trim();
    if (!v || v === (stored[k] ?? '').trim()) continue;
    Object.assign(next, addRemark(stored, item.key, role, by, v));
  }
  return next;
}
