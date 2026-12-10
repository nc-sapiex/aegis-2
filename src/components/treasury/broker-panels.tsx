"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  importDeals,
  recordBreachReason,
  saveApprovedBroker,
  type BreachNoteInput,
} from "@/actions/treasury/brokers";
import type { ApprovedBrokerRow } from "@/data-access/treasury";
import { CsvUploadForm } from "./csv-upload-form";
import { BUTTON, INPUT, LABEL, LINK, PRIMARY_BUTTON } from "./styles";
import { useStatusLine } from "./use-status-line";

function dayValue(date: Date | null): string {
  return date ? new Date(date).toISOString().slice(0, 10) : "";
}

export function AddBrokerForm({ today }: { today: string }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const id = React.useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    setPending(true);
    const result = await saveApprovedBroker({
      name: String(fd.get("name") ?? ""),
      registrationNo: String(fd.get("registrationNo") ?? ""),
      approvedOn: String(fd.get("approvedOn") ?? ""),
      validUntil: String(fd.get("validUntil") ?? "") || undefined,
      active: true,
      remark: String(fd.get("remark") ?? ""),
    });
    setPending(false);
    if (!result.success) {
      show(result.error, "error");
      return;
    }
    form.reset();
    show("Broker added.");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-4">
      <div className="min-w-[14rem]">
        <label htmlFor={`${id}-name`} className={LABEL}>
          Broker name
        </label>
        <input id={`${id}-name`} name="name" className={INPUT} required />
      </div>
      <div>
        <label htmlFor={`${id}-reg`} className={LABEL}>
          Registration no.
        </label>
        <input id={`${id}-reg`} name="registrationNo" className={INPUT} />
      </div>
      <div>
        <label htmlFor={`${id}-on`} className={LABEL}>
          Approved by Board on
        </label>
        <input
          id={`${id}-on`}
          name="approvedOn"
          type="date"
          defaultValue={today}
          className={INPUT}
          required
        />
      </div>
      <div>
        <label htmlFor={`${id}-until`} className={LABEL}>
          Valid until (optional)
        </label>
        <input
          id={`${id}-until`}
          name="validUntil"
          type="date"
          className={INPUT}
        />
      </div>
      <div className="min-w-[12rem]">
        <label htmlFor={`${id}-remark`} className={LABEL}>
          Remark
        </label>
        <input id={`${id}-remark`} name="remark" className={INPUT} />
      </div>
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? "Saving…" : "Add broker"}
      </button>
      {node}
    </form>
  );
}

export function ToggleBrokerButton({ broker }: { broker: ApprovedBrokerRow }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        className={`${LINK} text-[12.5px] disabled:opacity-40`}
        onClick={async () => {
          setPending(true);
          const result = await saveApprovedBroker({
            id: broker.id,
            name: broker.name,
            registrationNo: broker.registrationNo ?? undefined,
            approvedOn: dayValue(broker.approvedOn),
            // Restoring reopens the approval; withdrawing closes it today
            // (server side) unless an end date is already set.
            validUntil: broker.active
              ? dayValue(broker.validUntil) || undefined
              : undefined,
            active: !broker.active,
            remark: broker.remark ?? undefined,
          });
          setPending(false);
          if (!result.success) {
            show(result.error, "error");
            return;
          }
          router.refresh();
        }}
      >
        {broker.active ? "Withdraw approval" : "Restore approval"}
      </button>
      {node}
    </>
  );
}

export function DealImport() {
  return (
    <CsvUploadForm
      action={importDeals}
      submitLabel="Import deals"
      columnsHint="Columns: deal_date, deal_ref, isin, side (BUY / SELL), amount, broker (blank for a direct deal), counterparty_type (BANK / OTHER). Deals are added to those already held."
      successText={(data) =>
        `Imported ${(data as { imported: number }).imported} deals.`
      }
    />
  );
}

/** Reason capture for a flagged breach, for ACB review. */
export function BreachReasonForm({
  area,
  subjectKey,
  period,
}: Omit<BreachNoteInput, "reason">) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const id = React.useId();

  if (!open) {
    return (
      <button
        type="button"
        className={`${LINK} text-[12.5px]`}
        onClick={() => setOpen(true)}
      >
        Record reason
      </button>
    );
  }

  return (
    <form
      className="mt-1 space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        const reason = String(
          new FormData(event.currentTarget).get("reason") ?? "",
        );
        setPending(true);
        const result = await recordBreachReason({
          area,
          subjectKey,
          period,
          reason,
        });
        setPending(false);
        if (!result.success) {
          show(result.error, "error");
          return;
        }
        setOpen(false);
        show("Reason recorded for ACB review.");
        router.refresh();
      }}
    >
      <label htmlFor={`${id}-reason`} className={LABEL}>
        Reason for the breach
      </label>
      <textarea
        id={`${id}-reason`}
        name="reason"
        rows={2}
        className={INPUT}
        required
        minLength={5}
      />
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Saving…" : "Save reason"}
        </button>
        <button
          type="button"
          className={`${LINK} text-[12.5px]`}
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
      {node}
    </form>
  );
}
