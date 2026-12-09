"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn, formatDate } from "@/lib/utils";
import type { RequisitionView } from "@/data-access/requisitions";
import {
  canCloseRequisition,
  progressLabel,
  requisitionStatusWord,
} from "@/lib/requisition-rules";
import { createRequisitionFromTemplate } from "@/actions/requisitions/create-from-template";
import {
  addRequisitionItem,
  updateRequisitionDraft,
} from "@/actions/requisitions/update-items";
import { sendRequisition } from "@/actions/requisitions/send";
import { reviewRequisitionItem } from "@/actions/requisitions/review-item";
import { closeRequisition } from "@/actions/requisitions/close";
import { getRequisitionEvidenceDownloadUrl } from "@/actions/requisitions/evidence";
import {
  RegisterHeader,
  StateWord,
  buttonClass,
  formatFileSize,
  inputClass,
  itemCode,
  labelClass,
  linkClass,
  primaryButtonClass,
  useStatusLine,
} from "./ui";

type ShowStatus = ReturnType<typeof useStatusLine>["show"];

/** `Date` → `YYYY-MM-DD` for a date input, read in UTC like the column. */
function toDateInput(date: Date): string {
  return new Date(date).toISOString().slice(0, 10);
}

function defaultDueDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return date.toISOString().slice(0, 10);
}

// ─── Start ─────────────────────────────────────────────────────────────────

export function StartRequisition({
  engagementId,
  disabledReason,
}: {
  engagementId: string;
  /** Set when the engagement cannot take a requisition; shown instead. */
  disabledReason: string | null;
}) {
  const router = useRouter();
  const { show, line } = useStatusLine();
  const [dueDate, setDueDate] = React.useState(defaultDueDate);
  const [pending, startTransition] = React.useTransition();

  function start() {
    startTransition(async () => {
      const result = await createRequisitionFromTemplate({
        engagementId,
        dueDate,
      });
      if (!result.success) {
        show(result.error, "error");
        return;
      }
      show(`Started with ${result.data.itemCount} items.`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3 border-t border-[color:hsl(var(--foreground))] pt-3">
      <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
        No requisition yet. Start from the bank&apos;s template, edit the list,
        then send it to the branch.
      </p>
      {disabledReason ? (
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          {disabledReason}
        </p>
      ) : (
        <div className="flex items-end gap-3">
          <label className="space-y-1">
            <span className={labelClass}>Due date</span>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={cn(inputClass, "w-44")}
            />
          </label>
          <button
            type="button"
            disabled={pending || !dueDate}
            onClick={start}
            className={primaryButtonClass}
          >
            {pending ? "Starting…" : "Start from template"}
          </button>
        </div>
      )}
      {line}
    </div>
  );
}

// ─── Requisition (auditor side) ────────────────────────────────────────────

export function AuditorRequisition({
  requisition,
  canManage,
}: {
  requisition: RequisitionView;
  canManage: boolean;
}) {
  const { show, line } = useStatusLine();
  const close = canCloseRequisition({
    status: requisition.status,
    items: requisition.items,
  });

  return (
    <div className="space-y-4">
      <RequisitionSummary requisition={requisition} />

      {requisition.status === "DRAFT" && canManage ? (
        <DraftEditor requisition={requisition} onStatus={show} />
      ) : (
        <>
          <RegisterHeader right={canManage ? "Review" : "Status"} />
          <div>
            {requisition.items.map((item) => (
              <ReviewRow
                key={item.id}
                item={item}
                canReview={canManage && requisition.status === "SENT"}
                onStatus={show}
              />
            ))}
          </div>
          {canManage && requisition.status === "SENT" && (
            <>
              <AddItemForm requisitionId={requisition.id} onStatus={show} />
              <CloseControl
                requisitionId={requisition.id}
                blockedReason={close.ok ? null : close.error}
                onStatus={show}
              />
            </>
          )}
        </>
      )}
      {line}
    </div>
  );
}

function RequisitionSummary({ requisition }: { requisition: RequisitionView }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-[color:hsl(var(--muted-foreground))] tabular-nums">
      <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--foreground))] uppercase">
        {requisitionStatusWord(requisition.status)}
      </span>
      <span>Due {formatDate(requisition.dueDate)}</span>
      {requisition.sentAt && <span>Sent {formatDate(requisition.sentAt)}</span>}
      {requisition.closedAt && (
        <span>Closed {formatDate(requisition.closedAt)}</span>
      )}
      {requisition.status !== "DRAFT" && (
        <span className="text-[color:hsl(var(--foreground))]">
          {progressLabel(requisition.progress)}
        </span>
      )}
    </div>
  );
}

// ─── Draft editor ──────────────────────────────────────────────────────────

type DraftItem = { key: string; title: string; description: string };

function DraftEditor({
  requisition,
  onStatus,
}: {
  requisition: RequisitionView;
  onStatus: ShowStatus;
}) {
  const router = useRouter();
  const [dueDate, setDueDate] = React.useState(
    toDateInput(requisition.dueDate),
  );
  const [items, setItems] = React.useState<DraftItem[]>(() =>
    requisition.items.map((item) => ({
      key: item.id,
      title: item.title,
      description: item.description ?? "",
    })),
  );
  const [pending, startTransition] = React.useTransition();
  const nextKey = React.useRef(0);

  function update(key: string, patch: Partial<DraftItem>) {
    setItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }

  function payload() {
    return {
      requisitionId: requisition.id,
      dueDate,
      items: items.map(({ title, description }) => ({ title, description })),
    };
  }

  function save() {
    startTransition(async () => {
      const result = await updateRequisitionDraft(payload());
      if (!result.success) {
        onStatus(result.error, "error");
        return;
      }
      onStatus("Draft saved.");
      router.refresh();
    });
  }

  function send() {
    startTransition(async () => {
      const saved = await updateRequisitionDraft(payload());
      if (!saved.success) {
        onStatus(saved.error, "error");
        return;
      }
      const result = await sendRequisition({ requisitionId: requisition.id });
      if (!result.success) {
        onStatus(result.error, "error");
        router.refresh();
        return;
      }
      onStatus(
        result.data.notified > 0
          ? `Sent to ${result.data.notified} Branch Head${result.data.notified === 1 ? "" : "s"}.`
          : "Sent. No Branch Head is assigned to this branch, so no one was notified.",
      );
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="space-y-1">
          <span className={labelClass}>Due date</span>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className={cn(inputClass, "w-44")}
          />
        </label>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={save}
            className={buttonClass}
          >
            Save draft
          </button>
          <button
            type="button"
            disabled={pending || items.length === 0}
            onClick={send}
            className={primaryButtonClass}
          >
            {pending ? "Working…" : "Send to branch"}
          </button>
        </div>
      </div>

      <RegisterHeader right="" />
      <ol>
        {items.map((item, index) => (
          <li
            key={item.key}
            className="grid grid-cols-[64px_1fr_auto] gap-4 border-b border-[color:hsl(var(--border))] px-1.5 py-2.5"
          >
            <span className="pt-1.5 text-[13px] tabular-nums">
              {itemCode(index + 1)}
            </span>
            <div className="space-y-1.5">
              <input
                aria-label={`Item ${index + 1} title`}
                value={item.title}
                onChange={(e) => update(item.key, { title: e.target.value })}
                className={inputClass}
              />
              <textarea
                aria-label={`Item ${index + 1} description`}
                value={item.description}
                rows={2}
                onChange={(e) =>
                  update(item.key, { description: e.target.value })
                }
                className={inputClass}
              />
            </div>
            <button
              type="button"
              className={cn(linkClass, "self-start pt-1.5")}
              onClick={() =>
                setItems((prev) => prev.filter((i) => i.key !== item.key))
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={buttonClass}
        onClick={() =>
          setItems((prev) => [
            ...prev,
            { key: `new-${nextKey.current++}`, title: "", description: "" },
          ])
        }
      >
        Add item
      </button>
      <p className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        Once sent, the branch sees every item. Items can then be added but not
        edited or removed.
      </p>
    </div>
  );
}

// ─── Review row ────────────────────────────────────────────────────────────

function ReviewRow({
  item,
  canReview,
  onStatus,
}: {
  item: RequisitionView["items"][number];
  canReview: boolean;
  onStatus: ShowStatus;
}) {
  const router = useRouter();
  const [returning, setReturning] = React.useState(false);
  const [remark, setRemark] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  function review(status: "ACCEPTED" | "RETURNED") {
    startTransition(async () => {
      const result = await reviewRequisitionItem({
        itemId: item.id,
        status,
        remark: status === "RETURNED" ? remark : undefined,
      });
      if (!result.success) {
        onStatus(result.error, "error");
        return;
      }
      onStatus(status === "ACCEPTED" ? "Accepted." : "Returned to the branch.");
      setReturning(false);
      setRemark("");
      router.refresh();
    });
  }

  const reviewable = canReview && item.status === "SUBMITTED";

  return (
    <div
      role="group"
      aria-label={item.title}
      className="border-b border-[color:hsl(var(--border))]"
    >
      <div className="grid grid-cols-[64px_1fr_auto] gap-4 px-1.5 py-2.5">
        <div className="text-[13px] tabular-nums">
          {itemCode(item.sortOrder)}
          <div aria-live="polite">
            <StateWord status={item.status} />
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-[16px]">{item.title}</p>
          {item.description && (
            <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
              {item.description}
            </p>
          )}
          <ItemNotes item={item} />
          <EvidenceList evidence={item.evidence} onStatus={onStatus} />
        </div>
        <div className="flex items-start gap-3">
          {reviewable && (
            <>
              <button
                type="button"
                disabled={pending}
                onClick={() => review("ACCEPTED")}
                className={primaryButtonClass}
              >
                Accept
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setReturning((v) => !v)}
                className={linkClass}
                aria-expanded={returning}
              >
                Return
              </button>
            </>
          )}
        </div>
      </div>
      {returning && (
        <div className="flex items-end gap-3 border-l-2 border-[color:hsl(var(--warning))] px-3 py-2">
          <label className="flex-1 space-y-1">
            <span className="block text-[12.5px] text-[color:hsl(var(--warning))]">
              What must the branch correct? (required)
            </span>
            <textarea
              value={remark}
              rows={2}
              onChange={(e) => setRemark(e.target.value)}
              className={inputClass}
            />
          </label>
          <button
            type="button"
            disabled={pending || remark.trim().length === 0}
            onClick={() => review("RETURNED")}
            className={buttonClass}
          >
            Return to branch
          </button>
        </div>
      )}
    </div>
  );
}

/** Branch remark and review remark, as reference lines under the item. */
export function ItemNotes({
  item,
}: {
  item: RequisitionView["items"][number];
}) {
  return (
    <>
      {item.branchRemark && (
        <p className="text-[13px]">
          <span className="text-[color:hsl(var(--muted-foreground))]">
            Branch:{" "}
          </span>
          {item.branchRemark}
        </p>
      )}
      {item.reviewRemark && (
        <p className="text-[13px]">
          <span className="text-[color:hsl(var(--muted-foreground))]">
            Auditor:{" "}
          </span>
          {item.reviewRemark}
        </p>
      )}
    </>
  );
}

export function EvidenceList({
  evidence,
  onStatus,
}: {
  evidence: RequisitionView["items"][number]["evidence"];
  onStatus: ShowStatus;
}) {
  if (evidence.length === 0) return null;

  async function download(evidenceId: string) {
    const result = await getRequisitionEvidenceDownloadUrl({ evidenceId });
    if (!result.success) {
      onStatus(result.error, "error");
      return;
    }
    window.location.assign(result.data.downloadUrl);
  }

  return (
    <ul className="space-y-0.5">
      {evidence.map((file) => (
        <li key={file.id} className="text-[13px] tabular-nums">
          <button
            type="button"
            className={linkClass}
            onClick={() => void download(file.id)}
          >
            {file.filename}
          </button>
          <span className="text-[color:hsl(var(--muted-foreground))]">
            {" "}
            · {formatFileSize(file.fileSize)} · {formatDate(file.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ─── Add item after send ───────────────────────────────────────────────────

function AddItemForm({
  requisitionId,
  onStatus,
}: {
  requisitionId: string;
  onStatus: ShowStatus;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  function add() {
    startTransition(async () => {
      const result = await addRequisitionItem({
        requisitionId,
        item: { title, description },
      });
      if (!result.success) {
        onStatus(result.error, "error");
        return;
      }
      onStatus("Added. The branch has been told.");
      setTitle("");
      setDescription("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-2 border-t border-[color:hsl(var(--border-strong))] pt-3">
      <p className="text-[13px] text-[color:hsl(var(--foreground))]">
        Add an item
      </p>
      <label className="block space-y-1">
        <span className={labelClass}>Title</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={inputClass}
        />
      </label>
      <label className="block space-y-1">
        <span className={labelClass}>Description (optional)</span>
        <textarea
          value={description}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
          className={inputClass}
        />
      </label>
      <button
        type="button"
        disabled={pending || title.trim().length === 0}
        onClick={add}
        className={buttonClass}
      >
        Add item
      </button>
    </div>
  );
}

function CloseControl({
  requisitionId,
  blockedReason,
  onStatus,
}: {
  requisitionId: string;
  blockedReason: string | null;
  onStatus: ShowStatus;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  function closeIt() {
    startTransition(async () => {
      const result = await closeRequisition({ requisitionId });
      if (!result.success) {
        onStatus(result.error, "error");
        return;
      }
      onStatus("Requisition closed.");
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-3 border-t border-[color:hsl(var(--border))] pt-3">
      <button
        type="button"
        disabled={pending || blockedReason !== null}
        onClick={closeIt}
        className={buttonClass}
      >
        Close requisition
      </button>
      {blockedReason && (
        <span className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
          {blockedReason}
        </span>
      )}
    </div>
  );
}
