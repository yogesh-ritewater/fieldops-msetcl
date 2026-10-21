import type { WorkOrderStatus } from '@/types';

/**
 * DISPLAY-ONLY status for a survey / survey work order.
 *
 * When an engineer opens a sent-back survey and edits anything, the wizard
 * moves the stored status from 'changes_requested' to 'in_progress'
 * (ensureInProgress — firestore.rules require that transition before the
 * engineer may write). The send-back is then invisible in the status alone,
 * and lists read "In Progress" for a survey an approver rejected.
 *
 * The document still proves it: the approver's stage entry keeps
 * 'changes_requested' (the engineer cannot rewrite the approval record), and
 * a survey only returns to 'in_progress' after a submission through a
 * send-back. Lists use this to keep showing "Changes Requested" while the FE
 * reworks it. Nothing is written; the stored status is untouched.
 */
interface StatusSource {
  status: WorkOrderStatus;
  approvalStages?: readonly { status: string }[] | null;
  submittedAt?: Date | null;
}

/** True when an in-progress survey is really a sent-back one being reworked. */
export function isReworkingAfterSendBack(d: StatusSource): boolean {
  if (d.status !== 'in_progress') return false;
  return (d.approvalStages ?? []).some((s) => s.status === 'changes_requested') || !!d.submittedAt;
}

/** The status lists should show. */
export function displaySurveyStatus(d: StatusSource): WorkOrderStatus {
  return isReworkingAfterSendBack(d) ? 'changes_requested' : d.status;
}
