"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/utils";
import type { RequisitionView } from "@/data-access/requisitions";
import {
  isItemOpenForBranch,
  progressLabel,
  requisitionStatusWord,
} from "@/lib/requisition-rules";
import { respondToRequisitionItem } from "@/actions/requisitions/respond-item";
import {
  confirmRequisitionEvidenceUpload,
  requestRequisitionEvidenceUpload,
} from "@/actions/requisitions/evidence";
import { EvidenceList, ItemNotes } from "./auditor-requisition";
import {
  RegisterHeader,
  StateWord,
  buttonClass,
  inputClass,
  itemCode,
  linkClass,
  primaryButtonClass,
  useStatusLine,
} from "./ui";

type ShowStatus = ReturnType<typeof useStatusLine>["show"];

const ACCEPT =
  ".pdf,.jpg,.jpeg,.png,.docx,.xlsx,application/pdf,image/jpeg,image/png";

async function readFileHeader(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** The branch's view: attach files, mark Submitted or Not available. */
export function BranchRequisition({
  requisition,
}: {
  requisition: RequisitionView;
}) {
  const { show, line } = useStatusLine();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-[color:hsl(var(--muted-foreground))] tabular-nums">
        <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--foreground))] uppercase">
          {requisitionStatusWord(requisition.status)}
        </span>
        <span>Due {formatDate(requisition.dueDate)}</span>
        {requisition.sentAt && (
          <span>Received {formatDate(requisition.sentAt)}</span>
        )}
        <span className="text-[color:hsl(var(--foreground))]">
          {progressLabel(requisition.progress)}
        </span>
      </div>

      <RegisterHeader right="Your answer" />
      <div>
        {requisition.items.map((item) => (
          <BranchRow
            key={item.id}
            item={item}
            open={
              requisition.status === "SENT" && isItemOpenForBranch(item.status)
            }
            onStatus={show}
          />
        ))}
      </div>
      {line}
    </div>
  );
}

function BranchRow({
  item,
  open,
  onStatus,
}: {
  item: RequisitionView["items"][number];
  open: boolean;
  onStatus: ShowStatus;
}) {
  const router = useRouter();
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [notAvailable, setNotAvailable] = React.useState(false);
  const [remark, setRemark] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  async function upload(file: File) {
    setUploading(true);
    try {
      const requested = await requestRequisitionEvidenceUpload({
        itemId: item.id,
        fileHeader: await readFileHeader(file),
        fileName: file.name,
        fileSize: file.size,
      });
      if (!requested.success) {
        onStatus(requested.error, "error");
        return;
      }
      const put = await fetch(requested.data.presignedUrl, {
        method: "PUT",
        headers: { "Content-Type": requested.data.contentType },
        body: file,
      });
      if (!put.ok) {
        onStatus("Upload failed. Please try again.", "error");
        return;
      }
      const confirmed = await confirmRequisitionEvidenceUpload({
        itemId: item.id,
        s3Key: requested.data.s3Key,
        filename: file.name,
      });
      if (!confirmed.success) {
        onStatus(confirmed.error, "error");
        return;
      }
      onStatus(`Attached ${file.name}.`);
      router.refresh();
    } catch {
      onStatus("Upload failed. Please try again.", "error");
    } finally {
      setUploading(false);
    }
  }

  function respond(status: "SUBMITTED" | "NOT_AVAILABLE") {
    startTransition(async () => {
      const result = await respondToRequisitionItem({
        itemId: item.id,
        status,
        remark: status === "NOT_AVAILABLE" ? remark : undefined,
      });
      if (!result.success) {
        onStatus(result.error, "error");
        return;
      }
      onStatus(
        status === "SUBMITTED" ? "Marked submitted." : "Marked not available.",
      );
      setNotAvailable(false);
      setRemark("");
      router.refresh();
    });
  }

  const busy = pending || uploading;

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
        {open && (
          <div className="flex flex-wrap items-start justify-end gap-3">
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPT}
              className="hidden"
              aria-label={`Attach a file to ${item.title}`}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              className={buttonClass}
            >
              {uploading ? "Attaching…" : "Attach file"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => respond("SUBMITTED")}
              className={primaryButtonClass}
            >
              Submitted
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setNotAvailable((v) => !v)}
              aria-expanded={notAvailable}
              className={linkClass}
            >
              Not available
            </button>
          </div>
        )}
      </div>
      {open && notAvailable && (
        <div className="flex items-end gap-3 border-l-2 border-[color:hsl(var(--warning))] px-3 py-2">
          <label className="flex-1 space-y-1">
            <span className="block text-[12.5px] text-[color:hsl(var(--warning))]">
              Why is this not available? (required)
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
            disabled={busy || remark.trim().length === 0}
            onClick={() => respond("NOT_AVAILABLE")}
            className={buttonClass}
          >
            Mark not available
          </button>
        </div>
      )}
    </div>
  );
}
