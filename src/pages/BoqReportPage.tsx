import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDate } from '@/lib/taskUtils';
import { BOQ_REPORT_ITEMS, useBoqReport } from '@/lib/boqReport';

const fmt = (n: number) => n.toLocaleString('en-IN');
const pretty = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * BOQ Report — the survey BOQ ("Required to supply") of every substation, live
 * from the survey reports. Filters (zone, survey status, item, search) are
 * built from the data itself; totals and averages follow the filter.
 */
export function BoqReportPage() {
  const { rows, loading, error } = useBoqReport();
  const [zone, setZone] = useState('all');
  const [status, setStatus] = useState('all');
  const [item, setItem] = useState('all');     // only substations that need this item
  const [q, setQ] = useState('');

  const zones = useMemo(() => [...new Set(rows.map((r) => r.zone))].sort(), [rows]);
  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => rows.filter((r) =>
    (zone === 'all' || r.zone === zone)
    && (status === 'all' || r.status === status)
    && (item === 'all' || (r.qty[item] ?? 0) > 0)
    && (!q.trim() || `${r.substation} ${r.siteCode} ${r.sap} ${r.surveyor}`.toLowerCase().includes(q.trim().toLowerCase())),
  ), [rows, zone, status, item, q]);
  const totals = useMemo(() => Object.fromEntries(BOQ_REPORT_ITEMS.map((it) =>
    [it.key, shown.reduce((s, r) => s + (r.qty[it.key] ?? 0), 0)])) as Record<string, number>, [shown]);

  const chip = (active: boolean) => cn('rounded-full border px-3 py-1 text-xs font-medium',
    active ? 'border-brand-blue bg-brand-blue text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50');
  const select = 'h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm';

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4 pb-24">
      <div>
        <h2 className="text-xl font-bold text-gray-900">BOQ Report</h2>
        <p className="text-sm text-gray-500">Survey BOQ (required to supply) per substation, live from the surveys — filter to see totals for any group.</p>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load: {error}</p>}

      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-500">No surveys yet.</p>
      ) : (
        <>
          {/* Filters — options come from the surveys themselves */}
          <div className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(zone === 'all')} onClick={() => setZone('all')}>All zones ({rows.length})</button>
              {zones.map((z) => (
                <button key={z} type="button" className={chip(zone === z)} onClick={() => setZone(z)}>
                  {z} ({rows.filter((r) => r.zone === z).length})
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select className={select} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="all">Any survey status</option>
                {statuses.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
              </select>
              <select className={select} value={item} onChange={(e) => setItem(e.target.value)}>
                <option value="all">Any item</option>
                {BOQ_REPORT_ITEMS.map((it) => <option key={it.key} value={it.key}>Needs: {it.label}</option>)}
              </select>
              <label className="flex h-8 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-gray-200 px-2 sm:max-w-xs">
                <Search className="h-4 w-4 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search substation, code, SAP, surveyor"
                  className="w-full bg-transparent text-sm focus:outline-none" />
              </label>
              {(zone !== 'all' || status !== 'all' || item !== 'all' || q) && (
                <button type="button" className="text-xs text-brand-blue" onClick={() => { setZone('all'); setStatus('all'); setItem('all'); setQ(''); }}>Clear filters</button>
              )}
            </div>
          </div>

          {/* Item-wise totals for the filtered substations */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            <SummaryCard label="Substations" value={fmt(shown.length)} />
            {BOQ_REPORT_ITEMS.map((it) => (
              <SummaryCard key={it.key} label={`${it.label} (${it.unit})`} value={fmt(totals[it.key])} />
            ))}
          </div>

          {/* Substation-wise table */}
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[1400px] border-collapse text-sm">
              <thead className="bg-[#1f3a5f] text-xs text-white">
                <tr>
                  <th className="px-2 py-2 text-left">#</th>
                  <th className="px-2 py-2 text-left">Zone</th>
                  <th className="px-2 py-2 text-left">Substation</th>
                  <th className="px-2 py-2 text-left">SAP</th>
                  <th className="px-2 py-2 text-left">Survey date</th>
                  <th className="px-2 py-2 text-left">Surveyor</th>
                  <th className="px-2 py-2 text-left">Status</th>
                  {BOQ_REPORT_ITEMS.map((it) => (
                    <th key={it.key} className="px-2 py-2 text-center">{it.label}{it.unit === 'm' ? ' (m)' : ''}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={r.id} className="border-t border-gray-100 hover:bg-gray-50">
                    <td className="px-2 py-1.5 text-gray-500">{i + 1}</td>
                    <td className="px-2 py-1.5">{r.zone}</td>
                    <td className="px-2 py-1.5 font-medium text-gray-900">{r.substation}</td>
                    <td className="px-2 py-1.5 font-mono text-xs">{r.sap || r.siteCode}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-gray-600">{r.surveyDate ? formatDate(r.surveyDate) : '—'}</td>
                    <td className="px-2 py-1.5 text-gray-600">{r.surveyor || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-xs text-gray-600">{r.status ? pretty(r.status) : '—'}</td>
                    {BOQ_REPORT_ITEMS.map((it) => (
                      <td key={it.key} className="px-2 py-1.5 text-center">{fmt(r.qty[it.key] ?? 0)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-gray-300 bg-blue-50 font-bold">
                <tr>
                  <td className="px-2 py-2" colSpan={7}>TOTAL — {shown.length} substation{shown.length === 1 ? '' : 's'}</td>
                  {BOQ_REPORT_ITEMS.map((it) => <td key={it.key} className="px-2 py-2 text-center">{fmt(totals[it.key])}</td>)}
                </tr>
                <tr className="text-xs font-medium italic text-gray-600">
                  <td className="px-2 py-1.5" colSpan={7}>Average per substation</td>
                  {BOQ_REPORT_ITEMS.map((it) => (
                    <td key={it.key} className="px-2 py-1.5 text-center">{shown.length ? (totals[it.key] / shown.length).toFixed(1) : '—'}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2">
      <p className="truncate text-xs text-gray-500" title={label}>{label}</p>
      <p className="text-lg font-bold text-gray-900">{value}</p>
    </div>
  );
}
