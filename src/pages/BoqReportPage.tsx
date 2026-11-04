import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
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
  // Substations picked inside the selected zone (null = all of them).
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [breakdown, setBreakdown] = useState(false);

  const zones = useMemo(() => [...new Set(rows.map((r) => r.zone))].sort(), [rows]);
  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => rows.filter((r) =>
    (zone === 'all' || r.zone === zone)
    && (zone === 'all' || !picked || picked.has(r.id))
    && (status === 'all' || r.status === status)
    && (item === 'all' || (r.qty[item] ?? 0) > 0)
    && (!q.trim() || `${r.substation} ${r.siteCode} ${r.sap} ${r.surveyor}`.toLowerCase().includes(q.trim().toLowerCase())),
  ), [rows, zone, picked, status, item, q]);
  const zoneRows = useMemo(() => rows.filter((r) => r.zone === zone), [rows, zone]);
  const pickZone = (z: string) => { setZone(z); setPicked(null); };
  const toggleSs = (id: string) => {
    const next = new Set(picked ?? zoneRows.map((r) => r.id));
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked(next.size === zoneRows.length ? null : next);
  };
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
              <button type="button" className={chip(zone === 'all')} onClick={() => pickZone('all')}>All zones ({rows.length})</button>
              {zones.map((z) => (
                <button key={z} type="button" className={chip(zone === z)} onClick={() => pickZone(z)}>
                  {z} ({rows.filter((r) => r.zone === z).length})
                </button>
              ))}
            </div>
            {/* Zone picked: choose all or only some of its substations */}
            {zone !== 'all' && (
              <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                <label className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-gray-700">
                  <input type="checkbox" checked={!picked} onChange={() => setPicked(picked ? null : new Set())} />
                  All substations in {zone} ({zoneRows.length})
                </label>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                  {zoneRows.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 text-xs text-gray-700">
                      <input type="checkbox" checked={!picked || picked.has(r.id)} onChange={() => toggleSs(r.id)} />
                      <span className="truncate">{r.substation}</span>
                      <span className="font-mono text-[10px] text-gray-400">{r.sap || r.siteCode}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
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
                <button type="button" className="text-xs text-brand-blue" onClick={() => { pickZone('all'); setStatus('all'); setItem('all'); setQ(''); }}>Clear filters</button>
              )}
            </div>
          </div>

          {/* Item-wise totals for the filtered substations */}
          {/* Item totals are in the table's Total column; only the count up here. */}
          <div className="flex flex-wrap items-end justify-between gap-2">
            <SummaryCard label="Substations" value={fmt(shown.length)} />
            <button type="button" onClick={() => setBreakdown((v) => !v)}
              className={cn('rounded-lg border px-3 py-2 text-sm font-medium', breakdown ? 'border-brand-blue bg-brand-blue text-white' : 'border-gray-200 bg-white text-brand-blue hover:bg-blue-50')}>
              {breakdown ? 'Hide SS-wise breakdown' : 'Show SS-wise breakdown'}
            </button>
          </div>

          {/* Item-wise table: BOQ items down the side, substations across */}
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className={cn("border-collapse text-sm", !breakdown && "w-full")}>
              <thead className="bg-[#1f3a5f] text-xs text-white">
                <tr>
                  {/* Item and Total stay fixed while the substations scroll. */}
                  <th className="sticky left-0 z-10 w-[240px] min-w-[240px] bg-[#1f3a5f] px-3 py-2 text-left">Item</th>
                  <th className="sticky left-[240px] z-10 w-[64px] min-w-[64px] bg-[#1f3a5f] px-2 py-2 text-center">Unit</th>
                  <th className="sticky left-[304px] z-10 w-[90px] min-w-[90px] bg-[#16304f] px-3 py-2 text-center shadow-[2px_0_0_#cbd5e1]">Total</th>
                  <th className="px-2 py-2 text-center">Avg</th>
                  {breakdown && shown.map((r) => (
                    <th key={r.id} className="min-w-[110px] px-2 py-2 text-center align-bottom font-medium" title={`${r.zone} · ${r.surveyor}`}>
                      <span className="block leading-tight">{r.substation}</span>
                      <span className="block font-mono text-[10px] text-blue-200">{r.sap || r.siteCode}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BOQ_REPORT_ITEMS.map((it, i) => (
                  <tr key={it.key} className="border-t border-gray-100 hover:bg-gray-50">
                    <td className="sticky left-0 z-10 w-[240px] min-w-[240px] bg-white px-3 py-1.5 font-medium text-gray-900">{i + 1}. {it.label}</td>
                    <td className="sticky left-[240px] z-10 w-[64px] min-w-[64px] bg-white px-2 py-1.5 text-center text-gray-500">{it.unit}</td>
                    <td className="sticky left-[304px] z-10 w-[90px] min-w-[90px] bg-blue-50 px-3 py-1.5 text-center font-bold shadow-[2px_0_0_#cbd5e1]">{fmt(totals[it.key])}</td>
                    <td className="px-2 py-1.5 text-center text-xs italic text-gray-500">{shown.length ? (totals[it.key] / shown.length).toFixed(1) : '—'}</td>
                    {breakdown && shown.map((r) => (
                      <td key={r.id} className="px-2 py-1.5 text-center">{fmt(r.qty[it.key] ?? 0)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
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
