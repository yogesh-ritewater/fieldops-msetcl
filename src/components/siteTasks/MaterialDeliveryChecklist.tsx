import { useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ArrowLeft, Camera, Printer, ScanLine } from 'lucide-react';
import { PhotoZone } from '@/components/photos/PhotoZone';
import { cn } from '@/lib/utils';
import {
  getDeliveryItems, answerKey, photoKey, completedRows, type DeliveryField,
} from '@/lib/materialDeliveryChecklist';
import { BarcodeScanDialog } from './BarcodeScanDialog';
import { useDeliveryItems } from '@/hooks/useDeliveryItems';
import type { DeliveryItem } from '@/lib/materialDeliveryChecklist';
import { SignedPdfAttach } from '@/components/survey/SignedPdfAttach';
import { buildDeliveryPrintHtml, openDeliveryPrint, type DeliveryPrintInfo } from '@/lib/deliveryPrint';
import { SIGNED_PDFS_KEY, SIGNED_PHOTOS_KEY, readRemarks, REMARK_ROLE_LABEL } from '@/lib/materialDeliveryChecklist';

/**
 * Who is filling the checklist:
 *   admin     — every column (for now);
 *   warehouse — Warehouse Dispatch Quantity + Remarks only; everything else read-only;
 *   field     — the engineer's own cells (received, serial, photos, remarks);
 *   view      — read-only.
 */
export type ChecklistMode = 'field' | 'admin' | 'view' | 'warehouse';

interface Props {
  open: boolean;
  onClose: () => void;
  /** admin (for now) edits every column; field = engineer's own cells; view = read-only. */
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
  /** Substation / task details printed at the top of the PDF. */
  docInfo: DeliveryPrintInfo;
  /** Additional DO: outside admin mode, show only items with a Recommended-by-Project-Manager quantity. */
  orderedOnly?: boolean;
  /** FE task: no header PDF button, and the signed copy is uploaded on the task page. */
  compact?: boolean;
  /** Extra controls in the top strip (e.g. the warehouse's dispatch date). */
  headerExtra?: ReactNode;
  /** Bottom bar — e.g. the admin's Save button. Defaults to a Done button. */
  footer?: ReactNode;
}

const req = <span className="text-brand-red">*</span>;
const cellInput =
  'h-7 w-full rounded border border-gray-200 bg-white px-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-brand-blue/30 disabled:bg-gray-50';

/**
 * Full-screen "Bill of Quantity (As per Survey)" checklist, as a TABLE — one
 * row per item. Opened from a button on the task.
 *
 * Built on Radix Dialog (like the app's other dialogs) rather than a bare
 * portal: it opens on top of the task's side panel, and a plain portal sat
 * outside that panel's scroll lock, so the page could not be scrolled.
 */
export function MaterialDeliveryChecklist(props: Props) {
  const {
    open, onClose, mode, title, answers, onAnswer, photos, onPhotos, surveyQty, surveyLoading,
    showErrors, disabled, taskCode, taskId, footer, docInfo, orderedOnly, compact, headerExtra,
  } = props;
  const [printBlocked, setPrintBlocked] = useState(false);
  function generatePdf() {
    setPrintBlocked(!openDeliveryPrint(buildDeliveryPrintHtml(docInfo, answers, surveyQty, new Date(), orderedOnly)));
  }
  useDeliveryItems(); // re-render when the admin edits the item list
  const [scanFor, setScanFor] = useState<string | null>(null);
  const [photosFor, setPhotosFor] = useState<string | null>(null);

  const canEditAdmin = mode === 'admin';
  const canEditField = mode === 'field' || mode === 'admin';
  const canEditWarehouse = mode === 'admin' || mode === 'warehouse';
  const canEditRemarks = canEditField || mode === 'warehouse';
  const val = (item: string, f: DeliveryField) => answers[answerKey(item, f)] ?? '';
  const missing = (item: string, f: DeliveryField) => canEditField && showErrors && !val(item, f).trim();
  const done = completedRows(answers, photos);
  // Rows shown: an Additional DO lists only what the admin ordered (admin still sees all to choose).
  const rows = orderedOnly && mode !== 'admin'
    ? getDeliveryItems().filter((it) => (answers[answerKey(it.key, 'modified')] ?? '').trim())
    : getDeliveryItems();
  const photoItem = getDeliveryItems().find((it) => it.key === photosFor);

  const qty = (item: string, f: DeliveryField, editable: boolean) =>
    editable ? (
      <input
        type="number"
        inputMode="decimal"
        min={0}
        value={val(item, f)}
        onChange={(e) => onAnswer(answerKey(item, f), e.target.value)}
        disabled={disabled}
        className={cn(cellInput, 'text-center', missing(item, f) && f === 'received' && 'border-brand-red')}
      />
    ) : (
      <span className="block text-left font-medium text-gray-900 lg:text-center">{val(item, f) || '—'}</span>
    );

  /** One item's cells. Rendered as a table row (tablet/desktop) or a card (phone). */
  const cellsFor = (item: DeliveryItem) => {
    const survey = val(item.key, 'survey') || (surveyLoading ? '' : surveyQty[item.key] ?? '');
    const itemPhotos = photos[photoKey(item.key)] ?? [];
    const serial = val(item.key, 'serial');
    return {
      survey: surveyLoading && !survey ? '…' : survey || '—',
      modified: qty(item.key, 'modified', canEditAdmin),
      warehouse: qty(item.key, 'warehouse', canEditWarehouse),
      received: qty(item.key, 'received', canEditField),
      // Serial No. — typed or scanned; not asked for where the sheet says Not Required.
      serial: item.serial === 'none' ? (
        <span className="text-xs text-gray-400">Not required</span>
      ) : canEditField ? (
        <div className="flex gap-1">
          <input
            value={serial}
            onChange={(e) => onAnswer(answerKey(item.key, 'serial'), e.target.value)}
            disabled={disabled}
            placeholder={item.serial === 'optional' ? 'Optional' : 'Type or scan'}
            className={cn(cellInput, item.serial === 'required' && missing(item.key, 'serial') && 'border-brand-red')}
          />
          <button
            type="button"
            onClick={() => setScanFor(item.key)}
            disabled={disabled}
            title="Scan barcode"
            aria-label={`Scan barcode for ${item.label}`}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-gray-200 text-brand-blue hover:bg-blue-50"
          >
            <ScanLine className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <span className="break-all text-gray-900">{serial || '—'}</span>
      ),
      // Photos — thumbnail + count here, add/remove in a small pop-up.
      photos: (
        <button
          type="button"
          onClick={() => setPhotosFor(item.key)}
          className={cn(
            'flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs hover:bg-blue-50',
            canEditField && showErrors && itemPhotos.length === 0
              ? 'border-brand-red text-brand-red'
              : 'border-gray-200 text-gray-700',
          )}
        >
          {itemPhotos[0]
            ? <img src={itemPhotos[0]} alt="" className="h-5 w-5 rounded object-cover" />
            : <Camera className="h-4 w-4 text-brand-blue" />}
          {itemPhotos.length ? `${itemPhotos.length} photo${itemPhotos.length > 1 ? 's' : ''}` : canEditField ? 'Add photo' : 'None'}
        </button>
      ),
      // All remarks (admin / warehouse / FE) are kept; earlier ones are listed under the box.
      remarks: (
        <div className="flex flex-col gap-1">
          {canEditRemarks ? (
            <input
              value={val(item.key, 'remarks')}
              onChange={(e) => onAnswer(answerKey(item.key, 'remarks'), e.target.value)}
              disabled={disabled}
              className={cellInput}
            />
          ) : (
            <span className="text-gray-900">{val(item.key, 'remarks') || '—'}</span>
          )}
          {readRemarks(answers, item.key).length > 1 && (
            <ul className="text-[11px] leading-snug text-gray-500">
              {readRemarks(answers, item.key).slice(0, -1).map((r, i) => (
                <li key={i}><span className="font-medium">{REMARK_ROLE_LABEL[r.role]}{r.by ? ` (${r.by})` : ''}:</span> {r.text}</li>
              ))}
            </ul>
          )}
        </div>
      ),
    };
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[9999] flex flex-col bg-brand-background focus:outline-none"
          // Any panel still open behind this page (the substation's side panel)
          // locks page scrolling by cancelling wheel/touch events at the
          // document. Stopping them here — they never reach that lock — lets
          // this page scroll with the mouse wheel and by touch.
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center gap-3 border-b border-gray-200 bg-white px-3 py-2">
            <button type="button" onClick={onClose} aria-label="Back" className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="text-sm font-bold text-gray-900">
                Bill of Quantity (As per Survey)
              </DialogPrimitive.Title>
              <p className="truncate text-xs text-gray-500">{title}</p>
            </div>
            <span className="hidden shrink-0 rounded-full bg-brand-blue/10 px-2.5 py-1 text-xs font-semibold text-brand-blue sm:inline">
              {done}/{rows.length} received
            </span>
            {headerExtra}
            {!compact && <button
              type="button"
              onClick={generatePdf}
              className="flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-blue px-3 py-2 text-xs font-medium text-white hover:bg-brand-blue/90"
            >
              <Printer className="h-4 w-4" /> <span className="hidden sm:inline">Generate</span> PDF
            </button>}
          </div>
          {printBlocked && (
            <p className="bg-amber-50 px-4 py-2 text-xs text-amber-800">
              The browser blocked the new tab. Allow pop-ups for this site, then press Generate PDF again.
            </p>
          )}

          {/* Table — scrolls both ways inside the page */}
          <div className="flex-1 overflow-auto px-3 pb-3">
            <table className="mt-3 hidden min-w-[960px] w-full border-collapse lg:table border border-gray-500 bg-white text-[13px]">
              <caption className="border border-b-0 border-gray-500 bg-white py-2 text-base font-bold text-gray-900">
                Bill of Quantity (As per Survey)
              </caption>
              <thead className="sticky top-0 z-10 bg-gray-200 text-xs font-bold text-gray-900">
                <tr>
                  {[
                    ['S.No', 'w-10 text-center'],
                    ['Item', 'min-w-[170px] text-left'],
                    ['Unit', 'w-14 text-left'],
                    ['Required as per Survey', 'w-[88px] text-center'],
                    ['Recommended by Project Manager', 'w-[88px] text-center'],
                    ['Warehouse Dispatch Quantity', 'w-[88px] text-center'],
                    ['Received Quantity', 'w-[88px] text-center'],
                    ['Serial No.', 'min-w-[170px] text-left'],
                    ['Received Photos', 'w-28 text-left'],
                    ['Remarks', 'min-w-[130px] text-left'],
                  ].map(([h, cls]) => (
                    <th key={h} className={cn('border border-gray-500 px-1.5 py-1 text-xs leading-tight', cls)}>
                      {h}{h === 'Received Quantity' && canEditField ? <> {req}</> : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((item, i) => {
                  const c = cellsFor(item);
                  const td = 'border border-gray-400 px-1.5 py-1';
                  return (
                    <tr key={item.key} className="align-middle hover:bg-blue-50/30">
                      <td className={cn(td, 'text-center text-gray-500')}>{i + 1}</td>
                      <td className={cn(td, 'font-medium text-gray-900')}>{item.label}</td>
                      <td className={cn(td, 'text-gray-500')}>{item.unit}</td>
                      {/* Read-only quantity columns are light grey; editable ones stay white. */}
                      <td className={cn(td, 'bg-gray-100 text-center font-bold text-gray-900')}>{c.survey}</td>
                      <td className={cn(td, !canEditAdmin && 'bg-gray-100')}>{c.modified}</td>
                      <td className={cn(td, !canEditWarehouse && 'bg-gray-100')}>{c.warehouse}</td>
                      <td className={cn(td, !canEditField && 'bg-gray-100')}>{c.received}</td>
                      <td className={td}>{c.serial}</td>
                      <td className={td}>{c.photos}</td>
                      <td className={td}>{c.remarks}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Phone & tablet (below 1024px): one compact card per item — same cells, no sideways scrolling. */}
            <div className="mt-3 flex flex-col gap-2 lg:hidden">
              <p className="text-center text-sm font-bold text-gray-900">Bill of Quantity (As per Survey)</p>
              {rows.map((item, i) => {
                const c = cellsFor(item);
                const label = 'mb-0.5 block text-[11px] leading-tight text-gray-500';
                return (
                  <div key={item.key} className="rounded-lg border border-gray-300 bg-white p-2.5">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900">
                        <span className="mr-1 text-gray-400">{i + 1}.</span>{item.label}
                      </p>
                      <span className="shrink-0 text-xs text-gray-500">{item.unit}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 sm:grid-cols-4">
                      <div>
                        <span className={label}>Required as per Survey</span>
                        <span className="block text-sm font-bold text-gray-900">{c.survey}</span>
                      </div>
                      <div><span className={label}>Recommended by Project Manager</span>{c.modified}</div>
                      <div><span className={label}>Warehouse Dispatch Quantity</span>{c.warehouse}</div>
                      <div>
                        <span className={label}>Received Quantity {canEditField ? req : null}</span>
                        {c.received}
                      </div>
                      {item.serial !== 'none' && (
                        <div className="col-span-2 sm:col-span-4"><span className={label}>Serial No.</span>{c.serial}</div>
                      )}
                      <div><span className={label}>Received Photos</span>{c.photos}</div>
                      <div className="sm:col-span-3"><span className={label}>Remarks</span>{c.remarks}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {!compact && (
              <SignedDeliverySection photos={photos} onPhotos={onPhotos} canEdit={canEditField} disabled={disabled}
                taskCode={taskCode} taskId={taskId} siteCode={docInfo.siteCode} />
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-gray-200 bg-white px-3 py-2">
            <div className="flex justify-end gap-2">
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

          {/* Per-item photo pop-up */}
          <DialogPrimitive.Root open={!!photoItem} onOpenChange={(o) => { if (!o) setPhotosFor(null); }}>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-[10000] bg-black/40" />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                className="fixed left-1/2 top-1/2 z-[10000] w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-4 shadow-xl focus:outline-none"
              >
                <DialogPrimitive.Title className="mb-3 text-sm font-semibold text-gray-900">
                  Received Photos — {photoItem?.label}
                </DialogPrimitive.Title>
                {photoItem && (canEditField ? (
                  <PhotoZone
                    label="Received Photos"
                    photos={photos[photoKey(photoItem.key)] ?? []}
                    onPhotosChange={(urls) => onPhotos(photoKey(photoItem.key), urls)}
                    disabled={disabled}
                    taskNum={taskCode}
                    taskId={taskId}
                    // Upload file-name prefix only — kept free of ':' for Cloudinary.
                    subtaskId={`dl-${photoItem.key}`}
                    photoType="subtask"
                  />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {(photos[photoKey(photoItem.key)] ?? []).map((url) => (
                      <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                        <img src={url} alt="" className="h-24 w-24 rounded-md border border-gray-200 object-cover" />
                      </a>
                    ))}
                    {!(photos[photoKey(photoItem.key)]?.length) && <p className="text-sm text-gray-400">No photos yet.</p>}
                  </div>
                ))}
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setPhotosFor(null)}
                    className="rounded-lg bg-brand-blue px-4 py-2 text-sm font-medium text-white hover:bg-brand-blue/90"
                  >
                    Done
                  </button>
                </div>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <BarcodeScanDialog
            open={scanFor !== null}
            title={getDeliveryItems().find((it) => it.key === scanFor)?.label ?? ''}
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
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Signed delivery confirmation: the printed PDF, signed on paper and uploaded back. */
export function SignedDeliverySection({ photos, onPhotos, canEdit, disabled, taskCode, taskId, siteCode }: {
  photos: Record<string, string[]>; onPhotos: (key: string, urls: string[]) => void;
  canEdit: boolean; disabled: boolean; taskCode: string; taskId: string; siteCode: string;
}) {
  return (
      <section className="ml-auto mt-3 w-full max-w-xl rounded-lg border border-gray-200 bg-white p-2.5">
        <h3 className="text-sm font-semibold text-gray-900">Signed delivery confirmation</h3>
        <p className="mb-2 text-xs text-gray-500">
          Print the PDF, get it signed by the Field Engineer and the Substation Representative, then upload a photo or scan of the signed copy.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-medium text-gray-600">Photo</p>
            {canEdit ? (
              <PhotoZone
                label="Signed copy photos"
                photos={photos[SIGNED_PHOTOS_KEY] ?? []}
                onPhotosChange={(urls) => onPhotos(SIGNED_PHOTOS_KEY, urls)}
                disabled={disabled}
                taskNum={taskCode}
                taskId={taskId}
                subtaskId="dl-signed"
                photoType="subtask"
              />
            ) : (photos[SIGNED_PHOTOS_KEY]?.length ? (
              <div className="flex flex-wrap gap-2">
                {(photos[SIGNED_PHOTOS_KEY] ?? []).map((url) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                    <img src={url} alt="" className="h-24 w-24 rounded-md border border-gray-200 object-cover" />
                  </a>
                ))}
              </div>
            ) : <p className="text-sm text-gray-400">Not uploaded yet.</p>)}
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-gray-600">Or scanned PDF</p>
            <SignedPdfAttach
              pdfs={photos[SIGNED_PDFS_KEY] ?? []}
              onChange={(urls) => onPhotos(SIGNED_PDFS_KEY, urls)}
              siteCode={siteCode}
              readOnly={!canEdit || disabled}
            />
          </div>
        </div>
      </section>
  );
}
