import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, writeBatch } from 'firebase/firestore';
import { db } from '@/firebase/config';

/**
 * BOQ Report — the survey BOQ (required-to-supply quantities) per substation,
 * stored in Firestore `boqReport/{SAP}` so it can be filtered, totalled and
 * tracked. Admin writes; admin and viewer read (firestore.rules).
 */
export const BOQ_REPORT_ITEMS = [
  { key: 'rtu',          label: 'RTU',                       unit: 'No.' },
  { key: 'router',       label: 'Router',                    unit: 'No.' },
  { key: 'gps',          label: 'GPS',                       unit: 'No.' },
  { key: 'switch10',     label: 'Switch 10-port',            unit: 'No.' },
  { key: 'switch16',     label: 'Switch 16-port',            unit: 'No.' },
  { key: 'networkPanel', label: 'Network panel',             unit: 'No.' },
  { key: 'frtu',         label: 'FRTU',                      unit: 'No.' },
  { key: 'mfm',          label: 'MFM',                       unit: 'No.' },
  { key: 'cmr',          label: 'CMR',                       unit: 'No.' },
  { key: 'tpt',          label: 'TPI/TPT',                   unit: 'No.' },
  { key: 'cat6',         label: 'CAT6',                      unit: 'm' },
  { key: 'powerCable',   label: 'Power cable',               unit: 'm' },
  { key: 'controlCable', label: '12C×1.5 control cable',     unit: 'm' },
] as const;
export type BoqReportItemKey = (typeof BOQ_REPORT_ITEMS)[number]['key'];

export interface BoqReportRow {
  id: string;            // = SAP code
  sno: number;
  zone: string;
  substation: string;
  sap: string;
  surveyDate: string;
  qty: Record<BoqReportItemKey, number>;
  confidence: string;    // High / Medium / Low
  notes: string;
}

export function useBoqReport() {
  const [state, setState] = useState<{ rows: BoqReportRow[]; loading: boolean; error: string | null }>(
    { rows: [], loading: true, error: null });
  useEffect(() => onSnapshot(
    collection(db, 'boqReport'),
    (snap) => setState({
      rows: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BoqReportRow, 'id'>) }))
        .sort((a, b) => a.sno - b.sno),
      loading: false, error: null,
    }),
    (err) => setState({ rows: [], loading: false, error: err.message }),
  ), []);
  return state;
}

/** Writes rows keyed by SAP (existing SAPs are overwritten). */
export async function saveBoqReportRows(rows: Omit<BoqReportRow, 'id'>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 400) {
    const batch = writeBatch(db);
    rows.slice(i, i + 400).forEach((r) => batch.set(doc(db, 'boqReport', r.sap), r));
    await batch.commit();
  }
}
