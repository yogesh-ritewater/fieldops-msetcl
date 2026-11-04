import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useAuthStore } from '@/store/authStore';
import { cn } from '@/lib/utils';
import { BOQ_REPORT_ITEMS, saveBoqReportRows, useBoqReport, type BoqReportRow } from '@/lib/boqReport';
import { BOQ_REPORT_SEED_30OCT } from '@/lib/boqReportSeed';

const CONF_STYLE: Record<string, string> = {
  High: 'bg-green-100 text-green-800',
  Medium: 'bg-amber-100 text-amber-800',
  Low: 'bg-red-100 text-red-700',
};
const fmt = (n: number) => n.toLocaleString('en-IN');

/**
 * BOQ Report — survey BOQ per substation, filterable by zone / confidence /
 * search, with live totals for whatever is filtered and an item-wise summary.
 */
export function BoqReportPage() {
  const { rows, loading, error } = useBoqReport();
  const { currentUser } = useAuthStore();
  const { showToast } = useToast();
  const isAdmin = currentUser?.role === 'admin';
  const [zone, setZone] = useState('all');
  const [conf, setConf] = useState('all');
  const [q, setQ] = useState('');
  const [seeding, setSeeding] = useState(false);

  const zones = useMemo(() => [...new Set(rows.map((r) => r.zone))].sort(), [rows]);
  const shown = useMemo(() => rows.filter((r) =>
    (zone === 'all' || r.zone === zone)
    && (conf === 'all' || r.confidence === conf)
    && (!q.trim() || `${r.substation} ${r.sap} ${r.notes}`.toLowerCase().includes(q.trim().toLowerCase())),
  ), [rows, zone, conf, q]);
  const totals = useMemo(() => Object.fromEntries(BOQ_REPORT_ITEMS.map((it) =>
    [it.key, shown.reduce((s, r) => s + (r.qty?.[it.key] ?? 0), 0)])) as Record<string, number>, [shown]);

  async function loadSeed() {
    setSeeding(true);
    try {
      await saveBoqReportRows(BOQ_REPORT_SEED_30OCT);
      showToast(`Loaded ${BOQ_REPORT_SEED_30OCT.length} substations`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load', 'error');
    } finally {
      setSeeding(false);
    }
  }

  const chip = (active: boolean) => cn('rounded-full border px-3 py-1 text-xs font-medium',
    active ? 'border-brand-blue bg-brand-blue text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50');

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4 pb-24">
      <div>
        <h2 className="text-xl font-bold text-gray-900">BOQ Report</h2>
        <p className="text-sm text-gray-500">Survey BOQ (required to supply) per substation — filter to see totals for any zone or group.</p>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load: {error}</p>}

      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <p className="text-sm text-gray-600">No BOQ data yet.</p>
          {isAdmin && (
            <Button className="mt-3" onClick={loadSeed} disabled={seeding}>
              {seeding ? 'Loading…' : 'Load the 30-Oct-2026 survey consolidation (34 substations)'}
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* Filters */}
          <div className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(zone === 'all')} onClick={() => setZone('all')}>All zones ({rows.length})</button>
              {zones.map((z) => (
                <button key={z} type="button" className={chip(zone === z)} onClick={() => setZone(z)}>
                  {z} ({rows.filter((r) => r.zone === z).length})
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {['all', 'High', 'Medium', 'Low'].map((c) => (
                <button key={c} type="button" className={chip(conf === c)} onClick={() => setConf(c)}>
                  {c === 'all' ? 'Any confidence' : c}
                </button>
              ))}
              <label className="ml-auto flex h-8 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-gray-200 px-2 sm:flex-none">
                <Search className="h-4 w-4 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search substation, SAP, notes"
                  className="w-full bg-transparent text-sm focus:outline-none" />
              </label>
            </div>
          </div>

          {/* Item-wise totals for the filtered substations */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            <SummaryCard label="Substations" value={fmt(shown.length)} />
            {BOQ_REPORT_ITEMS.map((it) => (
              <SummaryCard key={it.key} label={`${it.label}${it.unit === 'm' ? ' (m)' : ''}`} value={fmt(totals[it.key])} />
            ))}
          </div>

          {/* Substation-wise table */}
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[1400px] border-collapse text-sm">
              <thead className="sticky top-0 bg-[#1f3a5f] text-xs text-white">
                <tr>
                  <th className="px-2 py-2 text-left">#</th>
                  <th className="px-2 py-2 text-left">Zone</th>
                  <th className="px-2 py-2 text-left">Substation</th>
                  <th className="px-2 py-2 text-left">SAP</th>
                  <th className="px-2 py-2 text-left">Survey date</th>
                  {BOQ_REPORT_ITEMS.map((it) => (
                    <th key={it.key} className="px-2 py-2 text-center">{it.label}{it.unit === 'm' ? ' (m)' : ''}</th>
                  ))}
                  <th className="px-2 py-2 text-center">Confidence</th>
                  <th className="px-2 py-2 text-left">Notes / doubts</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r: BoqReportRow) => (
                  <tr key={r.id} className="border-t border-gray-100 hover:bg-gray-50">
                    <td className="px-2 py-1.5 text-gray-500">{r.sno}</td>
                    <td className="px-2 py-1.5">{r.zone}</td>
                    <td className="px-2 py-1.5 font-medium text-gray-900">{r.substation}</td>
                    <td className="px-2 py-1.5 font-mono text-xs">{r.sap}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-gray-600">{r.surveyDate}</td>
                    {BOQ_REPORT_ITEMS.map((it) => (
                      <td key={it.key} className="px-2 py-1.5 text-center">{fmt(r.qty?.[it.key] ?? 0)}</td>
                    ))}
                    <td className="px-2 py-1.5 text-center">
                      <span className={cn('rounded px-2 py-0.5 text-xs font-medium', CONF_STYLE[r.confidence] ?? 'bg-gray-100 text-gray-600')}>{r.confidence || '—'}</span>
                    </td>
                    <td className="max-w-[360px] px-2 py-1.5 text-xs text-gray-600">{r.notes}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-gray-300 bg-blue-50 font-bold">
                <tr>
                  <td className="px-2 py-2" colSpan={5}>TOTAL — {shown.length} substation{shown.length === 1 ? '' : 's'}</td>
                  {BOQ_REPORT_ITEMS.map((it) => <td key={it.key} className="px-2 py-2 text-center">{fmt(totals[it.key])}</td>)}
                  <td colSpan={2} />
                </tr>
                <tr className="text-xs font-medium italic text-gray-600">
                  <td className="px-2 py-1.5" colSpan={5}>Average per substation</td>
                  {BOQ_REPORT_ITEMS.map((it) => (
                    <td key={it.key} className="px-2 py-1.5 text-center">{shown.length ? (totals[it.key] / shown.length).toFixed(1) : '—'}</td>
                  ))}
                  <td colSpan={2} />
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
      <p className="truncate text-xs text-gray-500">{label}</p>
      <p className="text-lg font-bold text-gray-900">{value}</p>
    </div>
  );
}
