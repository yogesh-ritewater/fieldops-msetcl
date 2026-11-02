import { useState, useEffect, useRef } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button }   from '@/components/ui/button';
import { Label }    from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  doc,
  collection,
  updateDoc,
  runTransaction,
  addDoc,
  serverTimestamp,
  onSnapshot,
  query,
  orderBy,
  Timestamp,
  writeBatch,
  getDocs,
  increment,
} from 'firebase/firestore';
import { db }                  from '@/firebase/config';
import { useFieldEngineers }   from '@/hooks/useFieldEngineers';
import { useApprovers, approverLabel } from '@/hooks/useApprovers';
import { useAuthStore }        from '@/store/authStore';
import { useToast }            from '@/components/ui/toast';
import { formatDate, formatDateTime } from '@/lib/taskUtils';
import type { SiteTask, TaskStatus } from '@/types';
import { MapPin, X, ChevronDown, ChevronUp, Archive, CheckCircle, RefreshCw, Trash2 } from 'lucide-react';
import { refreshSiteTaskSubtasks } from '@/hooks/useSiteTaskActions';
import { ClipboardList } from 'lucide-react';
import { useProjectStore } from '@/store/projectStore';
import { useSiteSurveyBoq } from '@/hooks/useSiteSurveyBoq';
import { saveDeliveryChecklist } from '@/hooks/useDeliveryChecklistSave';
import { releaseDispatchOrder, useSiteDispatchOrder } from '@/hooks/useDispatchOrders';
import { TaskDispatchOrders } from '@/components/sites/SiteDispatchOrderSection';
import { MaterialDeliveryChecklist } from '@/components/siteTasks/MaterialDeliveryChecklist';
import {
  getDeliveryItems, answerKey, completedRows, dispatchOrdersEnabled, logChangedRemarks, deliveryChecklistEnabled, isDeliveryKey,
} from '@/lib/materialDeliveryChecklist';

// ─── Constants ────────────────────────────────────────────────────────────────

const TASK_STATUS_BADGE: Record<TaskStatus, string> = {
  pending:           'bg-gray-100 text-gray-600',
  in_progress:       'bg-amber-50 text-amber-700',
  pending_approval:  'bg-violet-50 text-violet-700',
  changes_requested: 'bg-orange-50 text-orange-700',
  completed:         'bg-green-50 text-green-700',
  blocked:           'bg-red-50 text-red-700',
};

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending:           'Pending',
  in_progress:       'In Progress',
  pending_approval:  'Pending Approval',
  changes_requested: 'Changes Requested',
  completed:         'Completed',
  blocked:           'Blocked',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Convert a Date to the 'YYYY-MM-DD' string required by <input type="date">.
 * Uses local time components to avoid the UTC-midnight offset bug that
 * toISOString() introduces.
 */
function toDateInputValue(date: Date | null | undefined): string {
  if (!date) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ─── History type ─────────────────────────────────────────────────────────────

interface HistoryEntry {
  id:              string;
  submittedByName: string;
  submittedAt:     Date;
  status:          TaskStatus;
  blockedReason:   string | null;
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface SiteTaskDetailDrawerProps {
  task:      SiteTask | null;
  open:      boolean;
  onClose:   () => void;
  /** When true: hides the assignment form, the approver form, Archive Task and
   *  Refresh Subtasks. Used when opening from Recent Activity (read-only
   *  context). Forced on for a viewer regardless of what the caller passes. */
  readOnly?: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function SiteTaskDetailDrawer({
  task,
  open,
  onClose,
  readOnly = false,
}: SiteTaskDetailDrawerProps) {
  const { engineers, loading: engLoading } = useFieldEngineers();
  const { approvers, loading: apprLoading } = useApprovers();
  const { currentUser } = useAuthStore();
  const { showToast }   = useToast();

  // ── Bill of Quantity checklist (task types with it switched on) ─────────
  const { projects } = useProjectStore();
  const taskType = task
    ? projects.find((p) => p.id === task.projectId)?.taskTemplates?.find((t) => t.taskKey === task.taskKey)
    : undefined;
  const hasBoqChecklist = !!task && deliveryChecklistEnabled(taskType, task);
  const [boqOpen,    setBoqOpen]    = useState(false);
  const [boqAnswers, setBoqAnswers] = useState<Record<string, string>>({});
  const [boqPhotos,  setBoqPhotos]  = useState<Record<string, string[]>>({});
  const [boqSaving,  setBoqSaving]  = useState(false);
  const { order: dispatchOrder } = useSiteDispatchOrder(hasBoqChecklist ? task?.id : null);
  const boqSurvey = useSiteSurveyBoq(
    task?.siteId ?? '',
    currentUser ? { uid: currentUser.uid, role: currentUser.role } : null,
    hasBoqChecklist && boqOpen,
  );
  // Recommended by Project Manager starts pre-filled with the survey quantity (editable).
  // Not on an Additional DO, where only the items the admin orders get one.
  // Filled ONCE when the checklist opens (and the survey is loaded), so the
  // PM can clear or change a box afterwards — it never refills itself.
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (!boqOpen) { prefilledRef.current = false; return; }
    if (prefilledRef.current || boqSurvey.loading || dispatchOrder?.additional) return;
    prefilledRef.current = true;
    setBoqAnswers((prev) => {
      const next = { ...prev };
      for (const it of getDeliveryItems()) {
        const mk = answerKey(it.key, 'modified');
        if ((next[mk] ?? '').trim()) continue;
        const sv = (next[answerKey(it.key, 'survey')] ?? '').trim() || (boqSurvey.quantities[it.key] ?? '');
        if (sv) next[mk] = sv;
      }
      return next;
    });
  }, [boqOpen, boqSurvey.loading, boqSurvey.quantities, dispatchOrder?.additional]);
  const boqShown = boqAnswers;

  function openBoq() {
    if (!task) return;
    const a: Record<string, string> = {};
    for (const [k, v] of Object.entries(task.subtaskAnswers ?? {})) if (isDeliveryKey(k)) a[k] = v.value;
    const ph: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(task.subtaskPhotos ?? {})) if (isDeliveryKey(k)) ph[k] = v;
    setBoqAnswers(a);
    setBoqPhotos(ph);
    setBoqOpen(true);
  }

  async function saveBoq() {
    if (!task) return;
    setBoqSaving(true);
    try {
      const stored = Object.fromEntries(Object.entries(task.subtaskAnswers ?? {}).map(([k, v]) => [k, v.value]));
      const n = await saveDeliveryChecklist(task, logChangedRemarks(stored, boqShown, 'admin', currentUser?.name ?? 'Admin'), boqPhotos, boqSurvey.quantities);
      if (dispatchOrder && !dispatchOrder.released) {
        try { await releaseDispatchOrder(dispatchOrder.id); }
        catch (err) { console.error('[saveBoq] release failed:', err); showToast('Saved, but could not forward to the warehouse: ' + (err instanceof Error ? err.message : ''), 'error'); return; }
      }
      showToast(dispatchOrder && !dispatchOrder.released ? 'Saved — Dispatch Order sent to the warehouse' : n ? 'Bill of Quantity saved' : 'No changes to save', 'success');
      setBoqOpen(false);
    } catch (err) {
      console.error('[SiteTaskDetailDrawer] BOQ save failed:', err);
      showToast(err instanceof Error ? err.message : 'Could not save the Bill of Quantity', 'error');
    } finally {
      setBoqSaving(false);
    }
  }

  // ── Assignment state ──────────────────────────────────────────────────────
  const [selectedEngineerId, setSelectedEngineerId] = useState('');
  const [dueDateStr,         setDueDateStr]         = useState('');
  const [saving,             setSaving]             = useState(false);

  // ── Approver state ────────────────────────────────────────────────────────
  const [selectedApproverId, setSelectedApproverId] = useState('none');
  const [savingApprover,     setSavingApprover]     = useState(false);

  // ── Archive state ─────────────────────────────────────────────────────────
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [archiving,      setArchiving]      = useState(false);

  // ── Refresh subtasks state ────────────────────────────────────────────────
  const [refreshing, setRefreshing] = useState(false);

  // ── Lightbox ──────────────────────────────────────────────────────────────
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // ── Submission history ────────────────────────────────────────────────────
  const [showHistory,    setShowHistory]    = useState(false);
  const [history,        setHistory]        = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Tracks the assignedTo value captured when the drawer opened — used to
  // detect concurrent assignments before committing the transaction.
  const initialAssignedToRef = useRef<string | null>(null);

  // ── Reset when task changes ───────────────────────────────────────────────
  useEffect(() => {
    if (!task) return;
    setSelectedEngineerId(task.assignedTo ?? '');
    setDueDateStr(toDateInputValue(task.dueDate));
    setSaving(false);
    setSelectedApproverId(task.approverUid ?? 'none');
    setSavingApprover(false);
    setArchiveConfirm(false);
    setArchiving(false);
    setLightboxUrl(null);
    setShowHistory(false);
    setHistory([]);
    initialAssignedToRef.current = task.assignedTo;
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── History listener (lazy — only when section is expanded) ──────────────
  useEffect(() => {
    if (!task?.id || !showHistory) return;

    setHistoryLoading(true);

    const q = query(
      collection(db, 'siteTasks', task.id, 'updates'),
      orderBy('submittedAt', 'desc'),
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const entries: HistoryEntry[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id:              d.id,
            submittedByName: data['submittedByName'] ?? data['submittedBy'] ?? 'Unknown',
            submittedAt:     data['submittedAt']?.toDate?.() ?? new Date(),
            status:          (data['status'] ?? 'pending') as TaskStatus,
            blockedReason:   data['blockedReason'] ?? null,
          };
        });
        setHistory(entries);
        setHistoryLoading(false);
      },
      (err) => {
        console.error('[SiteTaskDetailDrawer] history listener error:', err);
        setHistoryLoading(false);
      },
    );

    return () => unsubscribe();
  }, [task?.id, showHistory]);

  // ── isDirty ───────────────────────────────────────────────────────────────
  // True when an engineer is selected AND something has actually changed from
  // the values captured when the drawer opened.
  const originalEngineerId  = task?.assignedTo         ?? '';
  const originalDueDateStr  = toDateInputValue(task?.dueDate);
  const isDirty =
    selectedEngineerId !== '' &&
    (selectedEngineerId !== originalEngineerId || dueDateStr !== originalDueDateStr);

  const originalApproverId = task?.approverUid ?? 'none';
  const isApproverDirty     = selectedApproverId !== originalApproverId;

  // ── Save assignment ───────────────────────────────────────────────────────
  async function handleSaveAssignment() {
    if (!task || !selectedEngineerId || !currentUser) return;
    const engineer = engineers.find((e) => e.uid === selectedEngineerId);
    if (!engineer) return;

    setSaving(true);
    try {
      const taskRef = doc(db, 'siteTasks', task.id);

      await runTransaction(db, async (tx) => {
        const snap = await tx.get(taskRef);
        if (!snap.exists()) throw new Error('Task no longer exists');

        const current = snap.data();

        // Concurrent assignment guard: if someone else assigned this task
        // after we opened the drawer, and it's not to the same engineer we're
        // about to assign — abort to avoid silently overwriting their work.
        if (
          current['assignedTo'] &&
          current['assignedTo'] !== initialAssignedToRef.current &&
          current['assignedTo'] !== selectedEngineerId
        ) {
          throw new Error(
            `This task was just assigned to ${
              current['assignedToName'] ?? 'another engineer'
            }. Please close and reopen to refresh.`,
          );
        }

        const dueDate = dueDateStr ? new Date(dueDateStr + 'T00:00:00') : null;

        tx.update(taskRef, {
          assignedTo:     engineer.uid,
          assignedToName: engineer.displayName,
          assignedToCode: engineer.engineerCode ?? null,
          dueDate:        dueDate ? Timestamp.fromDate(dueDate) : null,
          updatedAt:      serverTimestamp(),
        });
      });

      // Keep ref in sync so a second save in the same session is safe.
      initialAssignedToRef.current = engineer.uid;

      // Audit log — non-critical, never blocks the success toast.
      try {
        await addDoc(collection(db, 'auditLog'), {
          timestamp:  serverTimestamp(),
          uid:        currentUser.uid,
          userName:   currentUser.name,
          action:     'ASSIGN_SITE_TASK',
          detail:     `Assigned ${task.taskCode} to ${engineer.displayName}`,
          engineerUid:  engineer.uid,
          engineerName: engineer.displayName,
          siteTaskId: task.id,
          siteId:     task.siteId,
          projectId:  task.projectId,
        });
      } catch (auditErr) {
        console.warn('[SiteTaskDetailDrawer] auditLog failed:', auditErr);
      }

      showToast('Assignment saved', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save assignment';
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  }

  // ── Save approver ────────────────────────────────────────────────────────
  async function handleSaveApprover() {
    if (!task || !currentUser) return;

    const isNone   = selectedApproverId === 'none';
    const approver = isNone ? null : approvers.find((a) => a.uid === selectedApproverId);

    setSavingApprover(true);
    try {
      await updateDoc(doc(db, 'siteTasks', task.id), {
        approverUid:  approver?.uid          ?? null,
        approverName: approver?.displayName  ?? null,
        approverCode: approver?.engineerCode ?? null,
        updatedAt:    serverTimestamp(),
      });

      try {
        await addDoc(collection(db, 'auditLog'), {
          timestamp:  serverTimestamp(),
          uid:        currentUser.uid,
          userName:   currentUser.name,
          action:     'ASSIGN_APPROVER',
          detail:     `Set approver for ${task.taskCode} to ${approver?.displayName ?? 'none'}`,
          siteTaskId: task.id,
          siteId:     task.siteId,
        });
      } catch (auditErr) {
        console.warn('[SiteTaskDetailDrawer] approver auditLog failed:', auditErr);
      }

      showToast('Approver updated', 'success');
    } catch {
      showToast('Failed to update approver', 'error');
    } finally {
      setSavingApprover(false);
    }
  }

  // ── Archive ───────────────────────────────────────────────────────────────
  // Admin: delete the task for good, with its Dispatch Order (if any).
  const [deleting, setDeleting] = useState(false);
  // Admin: delete every Submission History entry of this task.
  async function deleteTaskHistory(taskId: string): Promise<void> {
    const snap = await getDocs(collection(db, 'siteTasks', taskId, 'updates'));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
  }
  const [clearingHistory, setClearingHistory] = useState(false);
  async function handleClearHistory() {
    if (!task || !window.confirm('Delete all Submission History of ' + task.taskCode + '? This cannot be undone.')) return;
    setClearingHistory(true);
    try { await deleteTaskHistory(task.id); showToast('History deleted', 'success'); }
    catch (err) { showToast(err instanceof Error ? err.message : 'Could not delete the history', 'error'); }
    finally { setClearingHistory(false); }
  }

  async function handleDelete() {
    if (!task) return;
    if (!window.confirm('Delete task ' + task.taskCode + ' permanently? Its checklist and Dispatch Order are removed. This cannot be undone.')) return;
    setDeleting(true);
    try {
      // Submission History is kept (audit trail); clear it separately if needed.
      const batch = writeBatch(db);
      batch.delete(doc(db, 'siteTasks', task.id));
      batch.delete(doc(db, 'dispatchOrders', task.id));
      batch.update(doc(db, 'sites', task.siteId), { taskCount: increment(-1), updatedAt: serverTimestamp() });
      await batch.commit();
      try {
        await addDoc(collection(db, 'auditLog'), {
          timestamp: serverTimestamp(), uid: currentUser?.uid ?? null, userName: currentUser?.name ?? null,
          action: 'DELETE_SITE_TASK', detail: 'Deleted task ' + task.taskCode,
          siteTaskId: task.id, siteId: task.siteId, projectId: task.projectId,
        });
      } catch { /* audit is non-critical */ }
      showToast('Task deleted', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete the task', 'error');
    } finally {
      setDeleting(false);
    }
  }

  async function handleArchive() {
    if (!task) return;
    setArchiving(true);
    try {
      await updateDoc(doc(db, 'siteTasks', task.id), {
        archived:   true,
        archivedAt: serverTimestamp(),
      });
      showToast('Task archived', 'success');
      onClose();
    } catch {
      showToast('Failed to archive task', 'error');
      setArchiving(false);
    }
  }

  // ── Refresh subtasks from project template ────────────────────────────────
  async function handleRefreshSubtasks(): Promise<void> {
    if (!task) return;
    setRefreshing(true);
    try {
      await refreshSiteTaskSubtasks(task.id, task.projectId, task.taskKey);
      showToast('Subtasks refreshed from template', 'success');
    } catch (err) {
      console.error('[SiteTaskDetailDrawer] refreshSiteTaskSubtasks failed:', err);
      showToast('Failed to refresh subtasks', 'error');
    } finally {
      setRefreshing(false);
    }
  }

  // ── Guard ─────────────────────────────────────────────────────────────────
  // This drawer is admin-only. Field engineers use UpdateSiteTaskDrawer instead.
  // The guard is placed after all hook calls to comply with React's rules of hooks.
  if (!task) return null;
  if (currentUser?.role === 'field') return null;

  // A viewer is read-only no matter what the caller passed — belt and braces
  // alongside the callers that already pass readOnly for them.
  const isReadOnly = readOnly || currentUser?.role === 'viewer';

  const subtaskPhotosList = Object.values(task.subtaskPhotos).flat();

  return (
    <>
      {/* Hidden while the BOQ checklist page is open: one dialog at a time, so the
          page scrolls normally (nested inside this Sheet, the mouse wheel was blocked). */}
      <Sheet open={open && !boqOpen} onOpenChange={(v) => !v && onClose()}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => e.stopPropagation()}
        >
          {/* ── Header ───────────────────────────────────────────────── */}
          <SheetHeader>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {/* Colour stripe badge */}
              <div
                className="w-2.5 h-5 rounded-sm shrink-0"
                style={{ backgroundColor: task.taskColour }}
              />
              <span className="text-xs font-mono text-gray-400">{task.taskCode}</span>
              <span
                className={`text-xs font-medium px-2 py-0.5 rounded-full ${TASK_STATUS_BADGE[task.status]}`}
              >
                {TASK_STATUS_LABELS[task.status]}
              </span>
            </div>
            <SheetTitle className="mt-1">{task.taskLabel}</SheetTitle>
            <p className="text-xs text-gray-500 mt-0.5">
              {task.siteName} · {task.projectName}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              Approver: {task.approverName ?? 'Unassigned (any admin may approve)'}
            </p>
          </SheetHeader>

          <div className="p-5 pt-4 flex flex-col gap-5 overflow-y-auto max-h-[70vh]">

            {/* ── Completed banner ─────────────────────────────────────── */}
            {task.status === 'completed' && (
              <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-lg p-4">
                <CheckCircle className="text-green-600 w-5 h-5 flex-shrink-0" />
                <div>
                  <p className="font-semibold text-green-800">Task Completed</p>
                  <p className="text-sm text-green-700">
                    {task.submittedAt
                      ? `Submitted ${formatDate(task.submittedAt)} by ${task.assignedToName ?? '—'}`
                      : `Completed by ${task.assignedToName ?? '—'}`}
                  </p>
                </div>
              </div>
            )}

            {/* ── Dispatch Orders (admin, Material Delivery task) ── */}
            {!isReadOnly && currentUser?.role === 'admin' && dispatchOrdersEnabled(taskType, task) && (
              <TaskDispatchOrders task={task} templates={projects.find((p) => p.id === task.projectId)?.taskTemplates ?? []} />
            )}

            {/* ── Bill of Quantity checklist ───────────────────────────── */}
            {hasBoqChecklist && (
              <section>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                  Bill of Quantity
                </h4>
                <button
                  type="button"
                  onClick={openBoq}
                  className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-3 text-left hover:border-brand-blue hover:bg-blue-50/40"
                >
                  <ClipboardList className="h-5 w-5 shrink-0 text-brand-blue" />
                  <span className="flex-1">
                    <span className="block text-sm font-medium text-gray-900">Bill of Quantity checklist</span>
                    <span className="block text-xs text-gray-500">
                      {completedRows(
                        Object.fromEntries(Object.entries(task.subtaskAnswers ?? {}).map(([k, v]) => [k, v.value])),
                        task.subtaskPhotos ?? {},
                      )}/{getDeliveryItems().length} items received · survey, admin, warehouse & received quantities
                    </span>
                    {dispatchOrder && !dispatchOrder.released && !isReadOnly && (
                      <span className="mt-1 block text-xs font-medium text-amber-700">Open and Save the BOQ to send the Dispatch Order to the warehouse.</span>
                    )}
                    {dispatchOrder?.released && (
                      <span className="mt-1 block text-xs font-medium text-green-700">
                        ✓ Forwarded to {dispatchOrder.warehouseName || 'the warehouse'}
                        {dispatchOrder.dispatchDate ? ` · Dispatched ${new Date(dispatchOrder.dispatchDate + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ' · Awaiting dispatch'}
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-medium text-brand-blue">Open</span>
                </button>
              </section>
            )}

            {/* ── Assignment ───────────────────────────────────────────── */}
            {/* Hidden in readOnly mode (Recent Activity context), and on tasks with
                Dispatch Orders — there the FE is assigned in the DO form. */}
            {!isReadOnly && !dispatchOrdersEnabled(taskType, task) && (
            <section>
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                Assignment
              </h4>

              {/*
               * When the engineers list is empty AND not loading, the user
               * store isn't populated — this is a field-engineer session where
               * UsersListener doesn't run.  Show a read-only summary instead
               * of an empty dropdown.
               */}
              {!engLoading && engineers.length === 0 ? (
                <div className="flex flex-col gap-2">
                  <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2.5">
                    <p className="text-sm text-gray-800 font-medium">
                      {task.assignedToName ?? 'Unassigned'}
                      {task.assignedToCode && (
                        <span className="text-xs text-gray-500 ml-1.5 font-normal">
                          ({task.assignedToCode})
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">Assigned engineer</p>
                  </div>
                  {task.dueDate && (
                    <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2.5">
                      <p className="text-sm text-gray-800 font-medium">
                        {task.dueDate.toLocaleDateString('en-GB', {
                          day: '2-digit', month: 'short', year: 'numeric',
                        })}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">Due date</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="stdd-engineer">Engineer</Label>
                    {engLoading ? (
                      <Skeleton className="h-9 rounded-md" />
                    ) : (
                      <Select
                        value={selectedEngineerId}
                        onValueChange={setSelectedEngineerId}
                      >
                        <SelectTrigger id="stdd-engineer">
                          <SelectValue placeholder="Select engineer…" />
                        </SelectTrigger>
                        <SelectContent>
                          {engineers.map((e) => (
                            <SelectItem key={e.uid} value={e.uid}>
                              {e.displayName}
                              {e.engineerCode ? ` (${e.engineerCode})` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="stdd-duedate">
                      Due Date{' '}
                      <span className="text-gray-400 font-normal text-xs">(optional)</span>
                    </Label>
                    <input
                      id="stdd-duedate"
                      type="date"
                      value={dueDateStr}
                      onChange={(e) => setDueDateStr(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    />
                  </div>

                  <Button
                    onClick={handleSaveAssignment}
                    disabled={!isDirty || saving || engLoading}
                    className="bg-brand-blue hover:bg-brand-navy text-white self-end"
                    size="sm"
                  >
                    {saving ? 'Saving…' : 'Save Assignment'}
                  </Button>
                </div>
              )}
            </section>
            )}

            {/* ── Approver ─────────────────────────────────────────────── */}
            {/* Hidden in readOnly mode (Recent Activity context) */}
            {!isReadOnly && (
            <section>
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                Approver
              </h4>
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="stdd-approver">Approver</Label>
                  {apprLoading ? (
                    <Skeleton className="h-9 rounded-md" />
                  ) : (
                    <Select
                      value={selectedApproverId}
                      onValueChange={setSelectedApproverId}
                    >
                      <SelectTrigger id="stdd-approver">
                        <SelectValue placeholder="Select approver…" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Unassigned (any admin may approve)</SelectItem>
                        {approvers.map((a) => (
                          <SelectItem key={a.uid} value={a.uid}>
                            {approverLabel(a)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <Button
                  onClick={handleSaveApprover}
                  disabled={!isApproverDirty || savingApprover || apprLoading}
                  className="bg-brand-blue hover:bg-brand-navy text-white self-end"
                  size="sm"
                >
                  {savingApprover ? 'Saving…' : 'Save Approver'}
                </Button>
              </div>
            </section>
            )}

            {/* ── Checklist ────────────────────────────────────────────── */}
            {task.subtasks.length > 0 && (
              <section>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                  Checklist
                </h4>
                <div className="flex flex-col">
                  {task.subtasks.map((sub) => {
                    const answer = task.subtaskAnswers[sub.subtaskId];
                    const val    = answer?.value ?? '';
                    const low    = val.toLowerCase();
                    return (
                      <div
                        key={sub.subtaskId}
                        className="flex items-start justify-between gap-3 py-2.5 border-b border-gray-100 last:border-0"
                      >
                        <span className="text-xs text-gray-600 leading-snug flex-1">
                          {sub.label}
                          {sub.isRequired && (
                            <span className="text-red-400 ml-0.5">*</span>
                          )}
                        </span>
                        <span className="shrink-0">
                          {low === 'yes' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-700">Yes</span>
                          ) : low === 'no' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-red-100 text-red-700">No</span>
                          ) : low === 'n/a' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-gray-100 text-gray-500">N/A</span>
                          ) : val ? (
                            <span className="text-xs text-gray-600">{val}</span>
                          ) : (
                            <span className="text-gray-300 text-xs">—</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ── Photos ───────────────────────────────────────────────── */}
            {(task.completionPhotos.length > 0 || subtaskPhotosList.length > 0) && (
              <section className="flex flex-col gap-4">
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Photos
                </h4>

                {/* Completion photos */}
                {task.completionPhotos.length > 0 && (
                  <div>
                    <p className="text-xs text-gray-400 mb-2">Completion photos</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {task.completionPhotos.map((url, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setLightboxUrl(url)}
                          className="aspect-square rounded-lg overflow-hidden border border-gray-200 hover:border-brand-blue transition-colors"
                        >
                          <img src={url} alt={`Completion photo ${i + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Checklist photos */}
                {subtaskPhotosList.length > 0 && (
                  <div>
                    <p className="text-xs text-gray-400 mb-2">Checklist photos</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {subtaskPhotosList.map((url, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setLightboxUrl(url)}
                          className="aspect-square rounded-lg overflow-hidden border border-gray-200 hover:border-brand-blue transition-colors"
                        >
                          <img src={url} alt={`Checklist photo ${i + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* ── GPS ──────────────────────────────────────────────────── */}
            <section>
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                GPS Location
              </h4>
              {task.location ? (
                <a
                  href={`https://www.google.com/maps?q=${task.location.lat},${task.location.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand-teal hover:underline flex items-center gap-1 text-sm"
                >
                  <MapPin className="w-4 h-4 shrink-0" />
                  {task.location.lat.toFixed(5)}, {task.location.lng.toFixed(5)}
                </a>
              ) : (
                <p className="text-xs text-gray-400">Not captured yet</p>
              )}
            </section>

            {/* ── Submission History ────────────────────────────────────── */}
            <section>
              <button
                type="button"
                className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wide w-full"
                onClick={() => setShowHistory((v) => !v)}
              >
                Submission History
                {showHistory
                  ? <ChevronUp   className="h-3.5 w-3.5" />
                  : <ChevronDown className="h-3.5 w-3.5" />
                }
              </button>

              {showHistory && (
                <div className="mt-3">
                  {currentUser?.role === 'admin' && !isReadOnly && history.length > 0 && (
                    <div className="mb-2 flex justify-end">
                      <button type="button" onClick={handleClearHistory} disabled={clearingHistory}
                        className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-500 hover:bg-red-50">
                        <Trash2 className="h-3.5 w-3.5" /> {clearingHistory ? 'Deleting…' : 'Clear history'}
                      </button>
                    </div>
                  )}
                  {historyLoading ? (
                    <div className="flex flex-col gap-2">
                      {[...Array(2)].map((_, i) => (
                        <Skeleton key={i} className="h-14 rounded-lg" />
                      ))}
                    </div>
                  ) : history.length === 0 ? (
                    <p className="text-xs text-gray-400 py-2">No submissions yet</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {history.map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-lg border border-gray-100 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-gray-800">
                              {entry.submittedByName}
                            </span>
                            <span
                              className={`text-xs font-medium px-2 py-0.5 rounded-full ${TASK_STATUS_BADGE[entry.status]}`}
                            >
                              {TASK_STATUS_LABELS[entry.status]}
                            </span>
                          </div>
                          <p className="text-xs text-gray-400 mt-1">
                            {formatDateTime(entry.submittedAt)}
                          </p>
                          {entry.blockedReason && (
                            <p className="text-xs text-red-500 mt-1 leading-snug">
                              {entry.blockedReason}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* ── Archive — hidden in readOnly mode ────────────────────── */}
            {!isReadOnly && (
            <div className="flex justify-end pt-1 pb-2">
              {archiveConfirm ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500">Archive this task?</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    onClick={() => setArchiveConfirm(false)}
                    disabled={archiving}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    className="bg-red-500 hover:bg-red-600 text-white text-xs"
                    onClick={handleArchive}
                    disabled={archiving}
                  >
                    {archiving ? 'Archiving…' : 'Confirm'}
                  </Button>
                </div>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs text-gray-500 border-gray-200 hover:border-red-200 hover:text-red-500"
                  onClick={() => setArchiveConfirm(true)}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Archive Task
                </Button>
              )}
              {currentUser?.role === 'admin' && !archiveConfirm && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs text-red-500 border-red-200 hover:bg-red-50"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleting ? 'Deleting…' : 'Delete Task'}
                </Button>
              )}
            </div>
            )}

            {/* ── Refresh subtasks from template — hidden in readOnly mode ── */}
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleRefreshSubtasks}
                disabled={refreshing}
                className="w-full text-xs text-gray-400 hover:text-gray-600 py-2 flex items-center justify-center gap-1 border-t border-gray-100 mt-2"
              >
                <RefreshCw className="w-3 h-3" />
                {refreshing ? 'Refreshing…' : 'Refresh subtasks from template'}
              </button>
            )}

          </div>
        </SheetContent>
      </Sheet>

      {task && hasBoqChecklist && (
          <MaterialDeliveryChecklist
            open={boqOpen}
            onClose={() => { if (!boqSaving) setBoqOpen(false); }}
            mode={isReadOnly ? 'view' : 'admin'}
            headerExtra={dispatchOrder && !dispatchOrder.released && !isReadOnly ? (
              <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                Save to send this DO to the warehouse
              </span>
            ) : dispatchOrder?.released ? (
              <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">
                ✓ Forwarded to warehouse
              </span>
            ) : undefined}
            orderedOnly={dispatchOrder?.additional ?? false}
            title={`${task.siteName ?? task.siteCode} · ${task.taskCode}`}
            answers={boqShown}
            onAnswer={(k, v) => setBoqAnswers((prev) => ({ ...prev, [k]: v }))}
            photos={boqPhotos}
            onPhotos={(k, urls) => setBoqPhotos((prev) => ({ ...prev, [k]: urls }))}
            surveyQty={boqSurvey.quantities}
            surveyLoading={boqSurvey.loading}
            showErrors={false}
            disabled={boqSaving}
            taskCode={task.taskCode}
            taskId={task.id}
            docInfo={{
              siteName: task.siteName ?? task.siteCode,
              siteCode: task.siteCode,
              taskCode: task.taskCode,
              projectName: task.projectName ?? null,
              city: task.city ?? null,
              warehouseName: dispatchOrder?.warehouseName ?? null,
              siteRepName: dispatchOrder?.siteRepName ?? null,
              dispatchDate: dispatchOrder?.dispatchDate ?? null,
              dispatchNote: dispatchOrder?.dispatchNote ?? null,
              fieldEngineer: task.assignedToName ?? null,
            }}
            footer={isReadOnly ? undefined : (
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => setBoqOpen(false)} disabled={boqSaving}>
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={saveBoq} disabled={boqSaving}>
                  {boqSaving ? 'Saving…' : 'Save'}
                </Button>
              </>
            )}
          />
        )}

      {/* ── Lightbox ─────────────────────────────────────────────────────── */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/90"
          onClick={(e) => { if (e.target === e.currentTarget) setLightboxUrl(null); }}
        >
          <button
            type="button"
            aria-label="Close photo"
            className="absolute top-4 right-4 text-white bg-black/40 rounded-full p-1.5 hover:bg-black/60 transition-colors"
            onClick={(e) => { e.stopPropagation(); e.preventDefault(); setLightboxUrl(null); }}
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full size"
            className="max-w-[95vw] max-h-[90vh] object-contain rounded-lg"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
