import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BOQ_REPORT_ITEMS, useBoqReport } from '@/lib/boqReport';

const fmt = (n: number) => n.toLocaleString('en-IN');

/**
 * BOQ Report — the survey BOQ ("Required to supply") of every substation, live
 * from the survey reports. Pick a zone, then all or some of its substations;
 * the item summary follows, and the SS-wise breakdown opens on demand.
 */
export function BoqReportPage() {
  const { rows, loading, error } = useBoqReport();
  const [zone, setZone] = useState('all');
  // Substations picked inside the selected zone (null = all of them).
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [breakdown, setBreakdown] = useState(false);
  const [listOpen, setListOpen] = useState(true);   // substation checklist expanded

  const zones = useMemo(() => [...new Set(rows.map((r) => r.zone))].sort(), [rows]);
  const zoneRows = useMemo(() => rows.filter((r) => r.zone === zone), [rows, zone]);
  const shown = useMemo(() => (zone === 'all' ? rows : zoneRows.filter((r) => !picked || picked.has(r.id))),
    [rows, zone, zoneRows, picked]);
  const totals = useMemo(() => Object.fromEntries(BOQ_REPORT_ITEMS.map((it) =>
    [it.key, shown.reduce((s, r) => s + (r.qty[it.key] ?? 0), 0)])) as Record<string, number>, [shown]);

  const pickZone = (z: string) => { setZone(z); setPicked(null); };
  const toggleSs = (id: string) => {
    const next = new Set(picked ?? zoneRows.map((r) => r.id));
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked(next.size === zoneRows.length ? null : next);
  };

  const chip = (active: boolean) => cn('rounded-full border px-3 py-1 text-xs font-medium',
    active ? 'border-brand-blue bg-brand-blue text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50');

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4 pb-24">
      <div>
        <h2 className="text-xl font-bold text-gray-900">BOQ Report</h2>
        <p className="text-sm text-gray-500">Survey BOQ (required to supply), live from the surveys.</p>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load: {error}</p>}

      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-500">No surveys yet.</p>
      ) : (
        <>
          {/* 1. Zone  2. All or selected substations of that zone */}
          <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(zone === 'all')} onClick={() => pickZone('all')}>All zones ({rows.length})</button>
              {zones.map((z) => (
                <button key={z} type="button" className={chip(zone === z)} onClick={() => pickZone(z)} onDoubleClick={() => setListOpen((v) => !v)} title="Double-click to show / hide its substations">
                  {z} ({rows.filter((r) => r.zone === z).length})
                  {zone === z && (
                    <span role="button" tabIndex={0} aria-label={listOpen ? 'Hide substations' : 'Show substations'}
                      onClick={(e) => { e.stopPropagation(); setListOpen((v) => !v); }}
                      className="ml-1 inline-flex align-middle">
                      {listOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {/* Collapsed: the whole substation box hides; reopen from the zone pill's arrow (or double-click). */}
            {zone !== 'all' && listOpen && (
              <div className="rounded-lg bg-gray-50 p-3">
                <div className={cn('flex items-center gap-2', listOpen && 'mb-2')}>
                  <label className="flex flex-1 items-center gap-2 text-sm font-semibold text-gray-800">
                    <input type="checkbox" className="h-4 w-4" checked={!picked} onChange={() => setPicked(picked ? null : new Set())} />
                    All substations in {zone}
                  </label>
                  {listOpen && (
                    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold',
                      picked ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-brand-blue')}>
                      {shown.length}/{zoneRows.length} selected
                    </span>
                  )}
                  <button type="button" onClick={() => setListOpen((v) => !v)} aria-label={listOpen ? 'Collapse' : 'Expand'}
                    className="rounded-md p-1 text-gray-500 hover:bg-gray-200">
                    {listOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                </div>
                {listOpen && <div className="grid max-h-40 grid-cols-1 gap-x-6 gap-y-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {zoneRows.map((r) => (
                    <label key={r.id} className="flex min-w-0 items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" className="h-4 w-4 shrink-0" checked={!picked || picked.has(r.id)} onChange={() => toggleSs(r.id)} />
                      <span className="truncate">{r.substation}</span>
                      <span className="shrink-0 font-mono text-[11px] text-gray-400">{r.sap || r.siteCode}</span>
                    </label>
                  ))}
                </div>}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-700">
              {zone === 'all' ? 'All zones' : zone}
              <span className="ml-2 font-normal text-gray-500">· {fmt(shown.length)}/{fmt(zone === 'all' ? rows.length : zoneRows.length)} substations selected</span>
            </h3>
            <button type="button" onClick={() => setBreakdown((v) => !v)} disabled={shown.length === 0}
              className={cn('rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-40',
                breakdown ? 'border-brand-blue bg-brand-blue text-white' : 'border-gray-200 bg-white text-brand-blue hover:bg-blue-50')}>
              {breakdown ? 'Hide SS-wise breakdown' : 'Show SS-wise breakdown'}
            </button>
          </div>

          {breakdown ? (
            /* SS-wise: items down the side (fixed), substations across */
            <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
              <table className="border-collapse text-sm">
                <thead className="bg-[#1f3a5f] text-xs text-white">
                  <tr>
                    <th className="sticky left-0 z-10 w-[240px] min-w-[240px] bg-[#1f3a5f] px-3 py-2 text-left">Item</th>
                    <th className="sticky left-[240px] z-10 w-[64px] min-w-[64px] bg-[#1f3a5f] px-2 py-2 text-center">Unit</th>
                    <th className="sticky left-[304px] z-10 w-[90px] min-w-[90px] bg-[#16304f] px-3 py-2 text-center shadow-[2px_0_0_#cbd5e1]">Total</th>
                    {shown.map((r) => (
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
                      <td className="sticky left-0 z-10 bg-white px-3 py-1.5 font-medium text-gray-900">{i + 1}. {it.label}</td>
                      <td className="sticky left-[240px] z-10 bg-white px-2 py-1.5 text-center text-gray-500">{it.unit}</td>
                      <td className="sticky left-[304px] z-10 bg-blue-50 px-3 py-1.5 text-center font-bold shadow-[2px_0_0_#cbd5e1]">{fmt(totals[it.key])}</td>
                      {shown.map((r) => (
                        <td key={r.id} className="px-2 py-1.5 text-center">{fmt(r.qty[it.key] ?? 0)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            /* Summary: one compact table of item totals */
            <div className="max-w-3xl overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-[#1f3a5f] text-xs text-white">
                  <tr>
                    <th className="w-10 px-3 py-2 text-left">#</th>
                    <th className="px-3 py-2 text-left">Item</th>
                    <th className="w-20 px-3 py-2 text-center">Unit</th>
                    <th className="w-28 px-3 py-2 text-right">Total</th>
                    <th className="w-28 px-3 py-2 text-right">Avg / SS</th>
                  </tr>
                </thead>
                <tbody>
                  {BOQ_REPORT_ITEMS.map((it, i) => (
                    <tr key={it.key} className="border-t border-gray-100 hover:bg-gray-50">
                      <td className="px-3 py-2 text-gray-400">{i + 1}</td>
                      <td className="px-3 py-2 font-medium text-gray-900">{it.label}</td>
                      <td className="px-3 py-2 text-center text-gray-500">{it.unit}</td>
                      <td className="px-3 py-2 text-right font-bold text-gray-900">{fmt(totals[it.key])}</td>
                      <td className="px-3 py-2 text-right text-gray-500">{shown.length ? (totals[it.key] / shown.length).toFixed(1) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
