import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase/config';
import { mapSurveyReport } from '@/hooks/useSurveyReport';
import { surveyQuantities } from '@/lib/materialDeliveryChecklist';

/**
 * "Required as per Survey" quantities for the BOQ checklist, read once from
 * the substation's survey BOQ.
 *
 * firestore.rules authorise a list query from its own constraints, so the
 * query depends on who is asking:
 *   admin / viewer — siteId alone (they may list every survey);
 *   anyone else    — siteId + assignedTo == this user (a field engineer may
 *                    only list surveys assigned to them). If someone else did
 *                    the survey, nothing is readable and those cells show "—".
 *
 * Inert unless `enabled`.
 */
export function useSiteSurveyBoq(
  siteId: string,
  user: { uid: string; role: string } | null,
  enabled: boolean,
) {
  const [result, setResult] = useState<{ key: string; quantities: Record<string, string | null> } | null>(null);
  const uid = user?.uid ?? null;
  const canListAll = user?.role === 'admin' || user?.role === 'viewer';
  const key = `${siteId}|${uid}|${canListAll}`;

  useEffect(() => {
    if (!enabled || !siteId || !uid) return;
    let cancelled = false;
    const col = collection(db, 'surveyReports');
    const q = canListAll
      ? query(col, where('siteId', '==', siteId))
      : query(col, where('siteId', '==', siteId), where('assignedTo', '==', uid));
    getDocs(q)
      .then((snap) => {
        // Latest survey wins if a site was surveyed more than once.
        const surveys = snap.docs
          .map((d) => mapSurveyReport(d.id, d.data()))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
        if (!cancelled) setResult({ key, quantities: surveyQuantities(surveys[0] ?? null) });
      })
      .catch((err) => {
        console.warn('[useSiteSurveyBoq] survey BOQ not readable:', err);
        if (!cancelled) setResult({ key, quantities: surveyQuantities(null) });
      });
    return () => { cancelled = true; };
  }, [enabled, siteId, uid, canListAll, key]);

  const ready = result?.key === key;
  return {
    quantities: ready ? result.quantities : surveyQuantities(null),
    loading: enabled && !ready,
  };
}
