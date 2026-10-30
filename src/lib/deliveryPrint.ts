/**
 * Printable "Bill of Quantity (As per Survey)" delivery confirmation.
 *
 * Opened in a NEW TAB as a standalone HTML page and printed from there
 * (window.print → "Save as PDF" or a printer). Standalone so the app's own
 * layout, dialogs and styles can never leak into the printout. No PDF library.
 *
 * The bottom carries the Substation In-charge's sign-off block: the
 * representative prints this, has it signed on paper, and uploads a photo /
 * scan of the signed copy back into the checklist as delivery confirmation.
 */
import { getDeliveryItems, answerKey } from '@/lib/materialDeliveryChecklist';

export interface DeliveryPrintInfo {
  siteName: string;
  siteCode: string;
  taskCode: string;
  projectName?: string | null;
  city?: string | null;
  /** Dispatching warehouse and receiving Site Representative, from the Dispatch Order. */
  warehouseName?: string | null;
  siteRepName?: string | null;
  /** Warehouse dispatch date, YYYY-MM-DD. */
  dispatchDate?: string | null;
  /** Reason printed when there is no dispatch date. */
  dispatchNote?: string | null;
}

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildDeliveryPrintHtml(
  info: DeliveryPrintInfo,
  answers: Record<string, string>,
  surveyQty: Record<string, string | null>,
  printedAt: Date = new Date(),
  /** Additional DO: print only the items with a Recommended-by-Project-Manager quantity. */
  orderedOnly = false,
): string {
  const val = (item: string, f: Parameters<typeof answerKey>[1]) => (answers[answerKey(item, f)] ?? '').trim();
  const items = orderedOnly
    ? getDeliveryItems().filter((it) => (answers[answerKey(it.key, 'modified')] ?? '').trim())
    : getDeliveryItems();
  const rows = items.map((item, i) => {
    const survey = val(item.key, 'survey') || surveyQty[item.key] || '';
    const serial = item.serial === 'none' ? '<span class="na">Not required</span>' : esc(val(item.key, 'serial'));
    return `<tr>
      <td class="c">${i + 1}</td>
      <td>${esc(item.label)}</td>
      <td class="c">${item.unit}</td>
      <td class="r">${esc(survey)}</td>
      <td class="r">${esc(val(item.key, 'modified'))}</td>
      <td class="r">${esc(val(item.key, 'warehouse'))}</td>
      <td class="r">${esc(val(item.key, 'received'))}</td>
      <td class="serial">${serial}</td>
      <td>${esc(val(item.key, 'remarks'))}</td>
    </tr>`;
  }).join('');

  const date = printedAt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const meta = [
    ['Substation', `${info.siteName} (${info.siteCode})`],
    ['Task', info.taskCode],
    ...(info.projectName ? [['Project', info.projectName]] : []),
    ...(info.city ? [['Location', info.city]] : []),
    ...(info.warehouseName ? [['Dispatched from', info.warehouseName]] : []),
    ...(info.siteRepName ? [['Site Representative', info.siteRepName]] : []),
    // Always printed; '—' until the warehouse sets it.
    ['Dispatch date', info.dispatchDate ? new Date(info.dispatchDate + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : (info.dispatchNote || '—')],
    ['Printed on', date],
  ].map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v)}</div>`).join('');

  return `<!doctype html>
<html><head><meta charset="utf-8">
<title>${orderedOnly ? 'Additional DO' : 'Material Delivery'} — ${esc(info.siteCode)} — ${esc(info.taskCode)}</title>
<style>
  * { box-sizing: border-box; }
  /* A4 portrait: 210mm wide, 10mm margins → 190mm of content. The page is
     laid out at that width on screen too, so what you see is what prints. */
  html { background: #e5e7eb; }
  body { font-family: Calibri, Arial, Helvetica, sans-serif; color: #000; margin: 0 auto; padding: 10mm;
         width: 210mm; min-height: 297mm; background: #fff; font-size: 9.5px; }
  h1 { text-align: center; font-size: 14px; margin: 0 0 6px; }
  .meta { display: flex; flex-wrap: wrap; gap: 2px 18px; margin-bottom: 8px; font-size: 9.5px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  /* Words never split mid-word; only a single over-long token (a serial) may break. */
  th, td { border: 1px solid #000; padding: 2px 3px; vertical-align: middle; overflow-wrap: break-word; word-break: normal; hyphens: none; }
  th { background: #d9d9d9; font-weight: 700; text-align: center; font-size: 8px; line-height: 1.15; overflow-wrap: normal; padding: 2px 1px; }
  td.c { text-align: center; } td.r { text-align: right; font-weight: 700; }
  td.serial { word-break: break-all; font-size: 8.5px; }
  .na { color: #666; font-style: italic; }
  .decl { margin: 10px 0 0; font-size: 9.5px; }
  /* Two sign-offs, no box: Field Engineer (left) and Substation Representative (right). */
  .signs { display: flex; justify-content: space-between; gap: 8%; margin-top: 18px; page-break-inside: avoid; break-inside: avoid; }
  .sign { width: 46%; }
  .sign h3 { margin: 0 0 6px; font-size: 10.5px; }
  .line { display: flex; align-items: flex-end; gap: 6px; margin: 9px 0 0; }
  .line span { white-space: nowrap; }
  .line i { flex: 1; border-bottom: 1px solid #000; height: 14px; }
  .sigbox { height: 40px; border-bottom: 1px solid #000; margin-top: 2px; }
  .toolbar { text-align: right; margin-bottom: 6px; }
  @media print {
    html { background: #fff; }
    .toolbar { display: none; }
    body { width: auto; min-height: 0; padding: 0; margin: 0; }
    @page { size: A4 portrait; margin: 10mm; }
  }
</style></head>
<body>
  <div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>
  <h1>${orderedOnly ? 'Additional DO' : 'Bill of Quantity (As per Survey)'} — Material Delivery Confirmation</h1>
  <div class="meta">${meta}</div>
  <table>
    <colgroup>
      <col style="width:4%"><col style="width:23%"><col style="width:5%"><col style="width:7.5%"><col style="width:7.5%">
      <col style="width:7.5%"><col style="width:7.5%"><col style="width:21%"><col style="width:16.5%">
    </colgroup>
    <thead><tr>
      <th>S.No</th><th>Item</th><th>Unit</th><th>Required as per Survey</th><th>Recommended by Project Manager</th>
      <th>Warehouse Dispatch Quantity</th><th>Received Quantity</th><th>Serial No.</th><th>Remarks</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="decl">Certified that the material listed above, in the quantities shown under “Received Quantity”, has been received at the substation in good condition.</p>
  <div class="signs">
    <div class="sign">
      <h3>Verified by — Field Engineer</h3>
      <div class="line"><span>Name:</span><i></i></div>
      <div class="line"><span>Designation:</span><i></i></div>
      <div class="line"><span>Date:</span><i></i></div>
      <div style="margin-top:10px">Signature:</div><div class="sigbox"></div>
    </div>
    <div class="sign">
      <h3>Received by — Substation Representative (MSETCL)</h3>
      <div class="line"><span>Name:</span><i></i></div>
      <div class="line"><span>Designation:</span><i></i></div>
      <div class="line"><span>Date:</span><i></i></div>
      <div style="margin-top:10px">Signature:</div><div class="sigbox"></div>
    </div>
  </div>
  <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });</script>
</body></html>`;
}

/**
 * Opens the printable page in a new tab. Must be called from a click (pop-up
 * blockers allow that). Returns false if the browser blocked the new tab.
 */
export function openDeliveryPrint(html: string): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
