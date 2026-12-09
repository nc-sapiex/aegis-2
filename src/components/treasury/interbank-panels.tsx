"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  deleteExposure,
  recordExposure,
  saveCounterparty,
  type CounterpartyInput,
  type ExposureInput,
} from "@/actions/treasury/interbank";
import type { CounterpartyRow } from "@/data-access/treasury";
import { INPUT, LABEL, LINK, PRIMARY_BUTTON } from "./styles";
import { useStatusLine } from "./use-status-line";
import { BANK_TYPE_LABELS, EXPOSURE_TYPE_LABELS } from "./labels";

export function CounterpartyForm() {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const id = React.useId();

  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fd = new FormData(form);
        setPending(true);
        const result = await saveCounterparty({
          name: String(fd.get("name") ?? ""),
          bankType: String(fd.get("bankType")) as CounterpartyInput["bankType"],
          underRbiDirections: fd.get("underRbiDirections") === "on",
          active: true,
        });
        setPending(false);
        if (!result.success) {
          show(result.error, "error");
          return;
        }
        form.reset();
        show("Bank added.");
        router.refresh();
      }}
    >
      <div className="min-w-[14rem]">
        <label htmlFor={`${id}-name`} className={LABEL}>
          Bank name
        </label>
        <input id={`${id}-name`} name="name" className={INPUT} required />
      </div>
      <div>
        <label htmlFor={`${id}-type`} className={LABEL}>
          Bank type
        </label>
        <select id={`${id}-type`} name="bankType" className={INPUT}>
          {Object.entries(BANK_TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 pb-2 text-[13px]">
        <input type="checkbox" name="underRbiDirections" />
        Under RBI directions (weak bank)
      </label>
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? "Saving…" : "Add bank"}
      </button>
      {node}
    </form>
  );
}

export function ToggleDirectionsButton({ bank }: { bank: CounterpartyRow }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  return (
    <>
      <button
        type="button"
        className={`${LINK} text-[12.5px]`}
        onClick={async () => {
          const result = await saveCounterparty({
            id: bank.id,
            name: bank.name,
            bankType: bank.bankType as CounterpartyInput["bankType"],
            underRbiDirections: !bank.underRbiDirections,
            active: bank.active,
          });
          if (!result.success) {
            show(result.error, "error");
            return;
          }
          router.refresh();
        }}
      >
        {bank.underRbiDirections
          ? "Mark directions lifted"
          : "Mark under RBI directions"}
      </button>
      {node}
    </>
  );
}

export function ExposureForm({
  banks,
  defaultDate,
}: {
  banks: CounterpartyRow[];
  defaultDate: string;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const id = React.useId();

  if (banks.length === 0) {
    return (
      <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
        Add a counterparty bank first.
      </p>
    );
  }

  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fd = new FormData(form);
        const asOfDate = String(fd.get("asOfDate") ?? "");
        setPending(true);
        const result = await recordExposure({
          counterpartyId: String(fd.get("counterpartyId") ?? ""),
          asOfDate,
          exposureType: String(
            fd.get("exposureType"),
          ) as ExposureInput["exposureType"],
          amount: Number(String(fd.get("amount") ?? "").replace(/,/g, "")),
          provisionHeld: Number(
            String(fd.get("provisionHeld") ?? "0").replace(/,/g, "") || "0",
          ),
        });
        setPending(false);
        if (!result.success) {
          show(result.error, "error");
          return;
        }
        form.reset();
        show("Exposure recorded.");
        router.push(`/treasury/interbank?asOf=${asOfDate}`);
        router.refresh();
      }}
    >
      <div>
        <label htmlFor={`${id}-date`} className={LABEL}>
          As at
        </label>
        <input
          id={`${id}-date`}
          name="asOfDate"
          type="date"
          defaultValue={defaultDate}
          className={INPUT}
          required
        />
      </div>
      <div className="min-w-[12rem]">
        <label htmlFor={`${id}-bank`} className={LABEL}>
          Bank
        </label>
        <select id={`${id}-bank`} name="counterpartyId" className={INPUT}>
          {banks
            .filter((b) => b.active)
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-type`} className={LABEL}>
          Instrument
        </label>
        <select id={`${id}-type`} name="exposureType" className={INPUT}>
          {Object.entries(EXPOSURE_TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-amount`} className={LABEL}>
          Amount (₹)
        </label>
        <input
          id={`${id}-amount`}
          name="amount"
          inputMode="decimal"
          className={INPUT}
          required
        />
      </div>
      <div>
        <label htmlFor={`${id}-prov`} className={LABEL}>
          Provision held (₹)
        </label>
        <input
          id={`${id}-prov`}
          name="provisionHeld"
          inputMode="decimal"
          defaultValue="0"
          className={INPUT}
        />
      </div>
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? "Saving…" : "Record exposure"}
      </button>
      {node}
    </form>
  );
}

export function DeleteExposureButton({ id }: { id: string }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  return (
    <>
      <button
        type="button"
        className={`${LINK} text-[12.5px]`}
        onClick={async () => {
          if (!window.confirm("Remove this exposure line?")) return;
          const result = await deleteExposure(id);
          if (!result.success) {
            show(result.error, "error");
            return;
          }
          router.refresh();
        }}
      >
        Remove
      </button>
      {node}
    </>
  );
}
