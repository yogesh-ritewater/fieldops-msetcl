import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ScanLine } from 'lucide-react';
import { PhotoZone } from '@/components/photos/PhotoZone';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  DELIVERY_ITEMS, answerKey, photoKey, completedRows, type DeliveryField,
} from '@/lib/materialDeliveryChecklist';
import { BarcodeScanDialog } from './BarcodeScanDialog';

export type ChecklistMode = 'field' | 'admin' | 'view';

interface Props {
  open: boolean;
  onClose: () => void;
  /** field = engineer fills received/serial/photos/remarks; admin = modified + warehouse; view = read-only. */
  mode: ChecklistMode;
  title: string;      // e.g. "100 KV VASHI S/S · E173/IOT/MATDEL-01"
  answers: Record<string, string>;
  onAnswer: (key: string, value: string) => void;
  photos: Record<string, string[]>;
  onPhotos: (key: string, urls: string[]) => void;
  /** Live "Required as per Survey" figures (a saved snapshot on the task wins). */
  surveyQty: Record<string, string | null>;
  surveyLoading: boolean;
  showErrors: boolean;
  disabled: boolean;
  taskCode: string;
  taskId: string;
  /** Bottom bar — e.g. the admin's Save button. Defaults to a Done button. */
  footer?: ReactNode;
}

const req = <span className="text-brand-red">*</span>;

/**
 * Full-screen "Bill of Quantity (As per Survey)" checklist page — opened from
 * a button on the task. One card per item (reads on a phone), with the four
 * quantities side by side: Required as per Survey, Modified by Admin,
 * Warehouse Quantity, Received Quantity. Then Serial No. (typed or scanned),
 * Received Photos and Remarks.
 */
export function MaterialDeliveryChecklist(props: Props) {
  const {
    open, onClose, mode, title, answers, onAnswer, photos, onPhotos, surveyQty, surveyLoading,
    showErrors, disabled, taskCode, taskId, footer,
  } = props;
  const [scanFor, setScanFor] = useState<string | null>(null);
  if (!open) return null;

  const val = (item: string, f: DeliveryField) => answers[answerKey(item, f)] ?? '';
  const missing = (item: string, f: DeliveryField) => mode !== 'view' && showErrors && !val(item, f).trim();
  const done = completedRows(answers, photos);
  // Admin edits every column for now; the field engineer's own screen comes later.
  const canEditField = mode === 'field' || mode === 'admin';

  const qtyCell = (
    label: string, item: string, field: DeliveryField, editable: boolean, unit: string, mark?: ReactNode,
  ) => (
    <label className="flex flex-col gap-1 text-[11px] text-gray-500">
      <span className="leading-tight">{label} {mark}</span>
      {editable ? (
        <Input
          type="number"
          inputMode="decimal"
          min={0}
          value={val(item, field)}
          onChange={(e) => onAnswer(answerKey(item, field), e.target.value)}
          disabled={disabled}
          className={cn('h-9', missing(item, field) && 'border-brand-red')}
        />
      ) : (
        <span className="flex h-9 items-center rounded-md bg-gray-50 px-2 text-sm font-semibold text-gray-900">
          {val(item, field) || '—'} <span className="ml-1 text-xs font-normal text-gray-400">{val(item, field) ? unit : ''}</span>
        </span>
      )}
    </label>
  );

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex flex-col bg-brand-background" role="dialog" aria-modal="true" aria-label="Bill of Quantity checklist">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-3">
        <button type="button" onClick={onClose} aria-label="Back" className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-gray-900">Bill of Quantity (As per Survey)</p>
          <p className="truncate text-xs text-gray-500">{title}</p>
        </div>
        <span className="shrink-0 rounded-full bg-brand-blue/10 px-2.5 py-1 text-xs font-semibold text-brand-blue">
          {done}/{DELIVERY_ITEMS.length} received
        </span>
      </div>

      {/* Items */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 p-4">
          {mode === 'admin' && (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-brand-blue">
              Enter the quantities, serial numbers (type or scan) and photos for each item, then press <b>Save</b>.
            </p>
          )}
          {DELIVERY_ITEMS.map((item, i) => {
            const survey = val(item.key, 'survey') || (surveyLoading ? '' : surveyQty[item.key] ?? '');
            const itemPhotos = photos[photoKey(item.key)] ?? [];
            const photoMissing = canEditField && showErrors && itemPhotos.length === 0;
            const serial = val(item.key, 'serial');
            return (
              <div key={item.key} className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
                <p className="mb-2 text-sm font-semibold text-gray-900">
                  <span className="mr-1 text-gray-400">{i + 1}.</span>{item.label}
                  <span className="ml-1 text-xs font-normal text-gray-400">({item.unit})</span>
                </p>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="flex flex-col gap-1 text-[11px] text-gray-500">
                    <span className="leading-tight">Required as per Survey</span>
                    <span className="flex h-9 items-center rounded-md bg-gray-50 px-2 text-sm font-semibold text-gray-900">
                      {surveyLoading && !survey ? '…' : survey || '—'}
                      <span className="ml-1 text-xs font-normal text-gray-400">{survey ? item.unit : ''}</span>
                    </span>
                  </div>
                  {qtyCell('Modified by Admin', item.key, 'modified', mode === 'admin', item.unit)}
                  {qtyCell('Warehouse Quantity', item.key, 'warehouse', mode === 'admin', item.unit)}
                  {qtyCell('Received Quantity', item.key, 'received', canEditField, item.unit, canEditField ? req : undefined)}
                </div>

                {item.serial !== 'none' && (
                  <div className="mt-2 flex flex-col gap-1 text-[11px] text-gray-500">
                    <span>
                      Serial No.{' '}
                      {item.serial === 'required' ? (canEditField ? req : null) : <span className="text-gray-400">(optional)</span>}
                    </span>
                    {canEditField ? (
                      <div className="flex gap-2">
                        <Input
                          value={serial}
                          onChange={(e) => onAnswer(answerKey(item.key, 'serial'), e.target.value)}
                          disabled={disabled}
                          placeholder="Type, or scan the barcode"
                          className={cn('h-9 flex-1', item.serial === 'required' && missing(item.key, 'serial') && 'border-brand-red')}
                        />
                        <button
                          type="button"
                          onClick={() => setScanFor(item.key)}
                          disabled={disabled}
                          className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-gray-200 px-3 text-xs font-medium text-brand-blue hover:bg-blue-50"
                        >
                          <ScanLine className="h-4 w-4" /> Scan
                        </button>
                      </div>
                    ) : (
                      <span className="rounded-md bg-gray-50 px-2 py-2 text-sm text-gray-900 break-all">{serial || '—'}</span>
                    )}
                  </div>
                )}

                <div className="mt-2">
                  {canEditField ? (
                    <div className={cn('rounded-md', photoMissing && 'ring-1 ring-brand-red')}>
                      <PhotoZone
                        label="Received Photos"
                        photos={itemPhotos}
                        onPhotosChange={(urls) => onPhotos(photoKey(item.key), urls)}
                        required
                        disabled={disabled}
                        taskNum={taskCode}
                        taskId={taskId}
                        // Upload file-name prefix only — kept free of ':' for Cloudinary.
                        subtaskId={`dl-${item.key}`}
                        photoType="subtask"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1 text-[11px] text-gray-500">
                      <span>Received Photos</span>
                      {itemPhotos.length === 0 ? (
                        <span className="text-sm text-gray-400">No photos yet.</span>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {itemPhotos.map((url) => (
                            <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                              <img src={url} alt="" className="h-16 w-16 rounded-md border border-gray-200 object-cover" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <label className="mt-2 flex flex-col gap-1 text-[11px] text-gray-500">
                  <span>Remarks <span className="text-gray-400">(optional)</span></span>
                  {canEditField ? (
                    <Input
                      value={val(item.key, 'remarks')}
                      onChange={(e) => onAnswer(answerKey(item.key, 'remarks'), e.target.value)}
                      disabled={disabled}
                      className="h-9"
                    />
                  ) : (
                    <span className="text-sm text-gray-900">{val(item.key, 'remarks') || '—'}</span>
                  )}
                </label>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer */}
      <div className="border-t border-gray-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-3xl justify-end gap-2">
          {footer ?? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-brand-blue px-4 py-2 text-sm font-medium text-white hover:bg-brand-blue/90"
            >
              Done
            </button>
          )}
        </div>
      </div>

      <BarcodeScanDialog
        open={scanFor !== null}
        title={DELIVERY_ITEMS.find((it) => it.key === scanFor)?.label ?? ''}
        onClose={() => setScanFor(null)}
        onResult={(code) => {
          if (scanFor) {
            // Several units (e.g. 12 FRTUs) → each scan is added to the list.
            const k = answerKey(scanFor, 'serial');
            const prev = (answers[k] ?? '').trim();
            const list = prev ? prev.split(/\s*,\s*/) : [];
            if (!list.includes(code)) onAnswer(k, [...list, code].join(', '));
          }
          setScanFor(null);
        }}
      />
    </div>,
    document.body,
  );
}
