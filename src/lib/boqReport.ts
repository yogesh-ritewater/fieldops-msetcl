import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/firebase/config';
import { mapSurveyReport } from '@/hooks/useSurveyReport';
import { SUPPLY_BOQ_MASTER } from '@/lib/boqMaster';

/**
 * BOQ Report — live from the survey reports: one row per substation (its
 * latest survey), with the "Required to supply" quantity of every supply BOQ
 * item. Columns come from SUPPLY_BOQ_MASTER, so nothing here is hard-coded.
 */
export const BOQ_REPORT_ITEMS = SUPPLY_BOQ_MASTER.map((m) => ({ key: m.itemKey, label: m.item, unit: m.unit }));

export interface BoqReportRow {
  id: string;            // survey id
  siteId: string;
  zone: string;
  substation: string;
  siteCode: string;
  sap: string;
  surveyDate: Date | null;
  surveyor: string;
  status: string;        // survey status (pending / submitted / approved …)
  qty: Record<string, number>;
}

export function useBoqReport() {
  const [state, setState] = useState<{ rows: BoqReportRow[]; loading: boolean; error: string | null }>(
    { rows: [], loading: true, error: null });
  useEffect(() => onSnapshot(
    collection(db, 'surveyReports'),
    (snap) => {
      // Latest survey per substation.
      const latest = new Map<string, ReturnType<typeof mapSurveyReport>>();
      for (const d of snap.docs) {
        const s = mapSurveyReport(d.id, d.data());
        const prev = latest.get(s.siteId);
        if (!prev || s.updatedAt.getTime() > prev.updatedAt.getTime()) latest.set(s.siteId, s);
      }
      const rows = [...latest.values()].map((s) => ({
        id: s.id,
        siteId: s.siteId,
        zone: s.zone ?? '—',
        substation: s.siteName,
        siteCode: s.siteCode,
        sap: s.sapCode ?? '',
        surveyDate: s.surveyDate ?? null,
        surveyor: s.surveyorName ?? s.assignedToName ?? '',
        status: String(s.status ?? ''),
        qty: Object.fromEntries((s.boqSupply ?? []).map((l) => [l.itemKey, l.notApplicable ? 0 : Number(l.requiredToSupply ?? 0) || 0])),
      })).sort((a, b) => a.zone.localeCompare(b.zone) || a.substation.localeCompare(b.substation));
      setState({ rows, loading: false, error: null });
    },
    (err) => setState({ rows: [], loading: false, error: err.message }),
  ), []);
  return state;
}
