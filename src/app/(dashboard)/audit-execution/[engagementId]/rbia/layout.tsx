import { getRequiredSession } from "@/data-access/session";
import { getEngagementWithTeam } from "@/data-access/audit-execution";
import { getEngagementMeetings } from "@/data-access/rbia-meetings";
import {
  getEngagementReadiness,
  getRequisitionProgress,
} from "@/data-access/engagement-readiness";
import { progressLabel } from "@/lib/requisition-rules";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { redirect, notFound } from "next/navigation";
import { ChevronLeft } from "@/lib/icons";
import { EngagementStepper } from "@/components/rbia/engagement-stepper";
import { StatusTransitionControl } from "@/components/rbia/status-transition-control";
import { TabNav } from "@/components/rbia/tab-nav";
import {
  annualPlanGate,
  ENGAGEMENT_TRANSITIONS,
  getBlockedEngagementTransition,
  isAdHocEngagement,
  type EngagementStatus,
} from "@/lib/engagement-state-machine";

// ---- Helper functions --------------------------------------------------------

/**
 * Derive the primary (non-CANCELLED) next status from the state machine.
 * Returns empty string for terminal states.
 */
function deriveNextStatus(status: string): string {
  const transitions = ENGAGEMENT_TRANSITIONS[status as EngagementStatus] ?? [];
  const primary = transitions.find((t) => t.to !== "CANCELLED");
  return primary?.to ?? "";
}

/**
 * Derive the transition button label from the state machine.
 */
function deriveTransitionLabel(status: string): string {
  const transitions = ENGAGEMENT_TRANSITIONS[status as EngagementStatus] ?? [];
  const primary = transitions.find((t) => t.to !== "CANCELLED");
  return primary?.label ?? "";
}

/**
 * Check if the meeting prerequisite is satisfied for the current status transition.
 */
function isPrerequisiteMet(
  status: string,
  openingMeetingRecorded: boolean,
  exitMeetingRecorded: boolean,
): boolean {
  if (status === "OPENING_MEETING") return openingMeetingRecorded;
  if (status === "EXIT_MEETING") return exitMeetingRecorded;
  return true;
}

/**
 * Get the prerequisite message for disabled tooltip.
 */
function getPrerequisiteMessage(status: string): string {
  if (status === "OPENING_MEETING") return "Record opening meeting first";
  if (status === "EXIT_MEETING") return "Record exit meeting first";
  return "";
}

// ---- Layout ------------------------------------------------------------------

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ engagementId: string }>;
}

/**
 * Shared layout for all RBIA engagement detail pages.
 *
 * Renders:
 * 1. Back link to audit list
 * 2. Engagement stepper showing current lifecycle stage
 * 3. Status transition control with disabled tooltip when prerequisite not met
 * 4. Tab navigation (Examination / Loan Portfolio / Sampling / Account Exam / Findings / Meetings / Score / Questions*)
 *    * Questions tab only visible to HIA/CAE (audit_execution:manage_sections permission)
 * 5. Page content (children -- each tab is a separate Next.js page)
 */
export default async function RbiaLayout({ children, params }: LayoutProps) {
  const { engagementId } = await params;
  const session = await getRequiredSession();
  const userRoles = session.user.roles;

  if (!hasPermission(userRoles, "audit_execution:read")) {
    redirect("/dashboard");
  }

  const engagement = await getEngagementWithTeam(session, engagementId);
  if (!engagement) {
    notFound();
  }

  // Load meeting status for stepper and transition prerequisites
  const meetings = await getEngagementMeetings(session, engagementId);
  const openingMeetingRecorded = meetings.some(
    (m) => m.meetingType === "OPENING",
  );
  const exitMeetingRecorded = meetings.some((m) => m.meetingType === "EXIT");

  const canManageStatus = hasPermission(
    userRoles,
    "audit_execution:manage_team",
  );
  const nextStatus = deriveNextStatus(engagement.status);
  const transitionLabel = deriveTransitionLabel(engagement.status);
  // PLANNED reads the state machine's own prerequisite (annual plan gate,
  // then team count) so the button agrees with the server action. Meeting
  // states keep the recorded-meeting check above.
  const plannedBlock =
    engagement.status === "PLANNED"
      ? getBlockedEngagementTransition("PLANNED", userRoles, {
          teamMemberCount: engagement.teamMembers.length,
          hasOpeningMeeting: false,
          hasExitMeeting: false,
          hasFrozenScore: false,
          ...annualPlanGate(engagement),
        })
      : null;
  const prerequisiteMet =
    plannedBlock === null &&
    isPrerequisiteMet(
      engagement.status,
      openingMeetingRecorded,
      exitMeetingRecorded,
    );
  const prerequisiteMessage =
    plannedBlock?.reason ?? getPrerequisiteMessage(engagement.status);
  const adHoc = isAdHocEngagement(engagement);

  // Finish-line gate: only the fieldwork phase (IN_PROGRESS -> EXIT_MEETING,
  // the state machine's nearest edge to the spec's "FIELDWORK -> REVIEW")
  // needs the examination finished before the auditor moves on.
  const readiness =
    engagement.status === "IN_PROGRESS"
      ? await getEngagementReadiness(session.user.tenantId, engagementId)
      : null;

  const basePath = `/audit-execution/${engagementId}/rbia`;

  // HIA/CAE only — conditionally show Questions tab
  const canManageQuestions = hasPermission(
    userRoles,
    "audit_execution:manage_sections",
  );
  const canReadRequisition = hasPermission(userRoles, "requisition:read");
  // Informational (spec §2): shown beside the tabs, never a transition gate.
  const requisitionProgress = canReadRequisition
    ? await getRequisitionProgress(session.user.tenantId, engagementId)
    : null;

  // Work program tab (SDD M9) — only when the control_library module is on.
  // isFeatureEnabled, not requireFeature: the flag gates this tab, not the
  // whole RBIA layout.
  const showWorkProgram =
    hasPermission(userRoles, "work_program:read") &&
    (await isFeatureEnabled(
      session.user.tenantId,
      MODULE_FLAGS.controlLibrary,
    ));

  return (
    <div className="space-y-4">
      {/* Back link */}
      <a
        href="/audit-execution"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm transition-colors"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to Audits
      </a>

      {adHoc && (
        <p className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
          <span className="mr-2 inline-block rounded-[2px] border border-[color:hsl(var(--border-strong))] px-1.5 text-[11px] tracking-[0.06em] uppercase">
            Ad hoc
          </span>
          Outside the annual audit plan
        </p>
      )}

      {/* Engagement stepper -- from Plan 22-01 */}
      <EngagementStepper
        currentStatus={engagement.status}
        openingMeetingRecorded={openingMeetingRecorded}
        exitMeetingRecorded={exitMeetingRecorded}
      />

      {/* Status transition control with disabled tooltip per CONTEXT.md */}
      {nextStatus &&
        (readiness && !readiness.fieldworkComplete ? (
          <div className="space-y-1 border-t border-[color:var(--border)] pt-2 text-[12.5px]">
            {readiness.needsRemarks > 0 && (
              <a
                href={basePath}
                className="block text-[color:var(--warning)] underline"
              >
                {readiness.needsRemarks} statement
                {readiness.needsRemarks === 1 ? "" : "s"} need remarks
              </a>
            )}
            {readiness.notSaved > 0 && (
              <a
                href={basePath}
                className="block text-[color:var(--destructive)] underline"
              >
                {readiness.notSaved} not saved
              </a>
            )}
            {readiness.draftActionPoints > 0 && (
              <a
                href={`${basePath}/findings`}
                className="block text-[color:var(--muted-foreground)] underline"
              >
                {readiness.draftActionPoints} action point
                {readiness.draftActionPoints === 1 ? "" : "s"} in draft
              </a>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <StatusTransitionControl
              currentStatus={engagement.status}
              nextStatus={nextStatus}
              label={transitionLabel}
              engagementId={engagementId}
              canTransition={canManageStatus}
              prerequisiteMet={prerequisiteMet}
              prerequisiteMessage={prerequisiteMessage}
            />
            {canManageStatus && plannedBlock && (
              <span className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                {plannedBlock.reason}
              </span>
            )}
          </div>
        ))}

      {requisitionProgress && requisitionProgress.status !== "DRAFT" && (
        <a
          href={`${basePath}/requisition`}
          className="block text-[12.5px] text-[color:hsl(var(--muted-foreground))] tabular-nums underline"
        >
          {progressLabel(requisitionProgress)}
        </a>
      )}

      {/* Tab navigation -- URL-based segments */}
      <TabNav
        tabs={[
          // Pre-audit (SDD M2): before fieldwork, so first in the row
          ...(canReadRequisition
            ? [
                {
                  key: "requisition",
                  label: "Requisition",
                  href: `${basePath}/requisition`,
                },
              ]
            : []),
          {
            key: "examination",
            label: "Examination",
            href: basePath,
          },
          {
            key: "loan-portfolio",
            label: "Loan Portfolio",
            href: `${basePath}/loan-portfolio`,
          },
          {
            key: "sampling",
            label: "Sampling",
            href: `${basePath}/sampling`,
          },
          {
            key: "account-exam",
            label: "Account Exam",
            href: `${basePath}/examination/CRD-HLN`,
          },
          ...(showWorkProgram
            ? [
                {
                  key: "work-program",
                  label: "Work Program",
                  href: `${basePath}/work-program`,
                },
              ]
            : []),
          {
            key: "findings",
            label: "Findings",
            href: `${basePath}/findings`,
          },
          {
            key: "meetings",
            label: "Meetings",
            href: `${basePath}/meetings`,
          },
          {
            key: "score",
            label: "Score",
            href: `${basePath}/score`,
          },
          // HIA/CAE only — hidden from auditors
          ...(canManageQuestions
            ? [
                {
                  key: "questions",
                  label: "Questions",
                  href: `${basePath}/questions`,
                },
              ]
            : []),
        ]}
      />

      {/* Page content */}
      {children}
    </div>
  );
}
