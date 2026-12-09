"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  addBalanceFigure,
  saveTreasuryLimits,
} from "@/actions/treasury/limits";
import type { LimitBasis, TreasuryLimits } from "@/lib/treasury-engine";
import { INPUT, LABEL, PRIMARY_BUTTON } from "./styles";
import { useStatusLine } from "./use-status-line";

const PCT_FIELDS: { key: keyof TreasuryLimits; label: string }[] = [
  { key: "brokerSharePct", label: "Broker share of annual deal volume (%)" },
  { key: "nonSlrCapPct", label: "Non-SLR cap, % of total deposits" },
  { key: "htmCeilingPct", label: "HTM ceiling, % of total investments" },
  { key: "singleBankPct", label: "Single-bank exposure (%)" },
  { key: "aggregateInterbankPct", label: "Aggregate inter-bank exposure (%)" },
  { key: "ucbToUcbPct", label: "UCB-to-UCB exposure (%)" },
  {
    key: "weakBankProvisionPct",
    label: "Provision on banks under RBI directions (%)",
  },
];

const BASIS_FIELDS: {
  key: "singleBankBasis" | "aggregateInterbankBasis" | "ucbToUcbBasis";
  label: string;
}[] = [
  { key: "singleBankBasis", label: "Single-bank limit measured on" },
  { key: "aggregateInterbankBasis", label: "Aggregate limit measured on" },
  { key: "ucbToUcbBasis", label: "UCB-to-UCB limit measured on" },
];

export function LimitsForm({
  limits,
  canManage,
}: {
  limits: TreasuryLimits;
  canManage: boolean;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const id = React.useId();

  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const fd = new FormData(event.currentTarget);
        const value = (k: string) => Number(String(fd.get(k) ?? ""));
        setPending(true);
        const result = await saveTreasuryLimits({
          brokerSharePct: value("brokerSharePct"),
          nonSlrCapPct: value("nonSlrCapPct"),
          nonSlrMinRating: String(fd.get("nonSlrMinRating") ?? ""),
          htmCeilingPct: value("htmCeilingPct"),
          singleBankPct: value("singleBankPct"),
          singleBankBasis: String(fd.get("singleBankBasis")) as LimitBasis,
          aggregateInterbankPct: value("aggregateInterbankPct"),
          aggregateInterbankBasis: String(
            fd.get("aggregateInterbankBasis"),
          ) as LimitBasis,
          ucbToUcbPct: value("ucbToUcbPct"),
          ucbToUcbBasis: String(fd.get("ucbToUcbBasis")) as LimitBasis,
          weakBankProvisionPct: value("weakBankProvisionPct"),
        });
        setPending(false);
        if (!result.success) {
          show(result.error, "error");
          return;
        }
        show("Limits saved.");
        router.refresh();
      }}
    >
      <fieldset
        disabled={!canManage}
        className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
      >
        {PCT_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`${id}-${f.key}`} className={LABEL}>
              {f.label}
            </label>
            <input
              id={`${id}-${f.key}`}
              name={f.key}
              type="number"
              step="0.01"
              min="0"
              max="100"
              defaultValue={String(limits[f.key])}
              className={INPUT}
              required
            />
          </div>
        ))}
        <div>
          <label htmlFor={`${id}-rating`} className={LABEL}>
            Lowest acceptable non-SLR rating
          </label>
          <input
            id={`${id}-rating`}
            name="nonSlrMinRating"
            defaultValue={limits.nonSlrMinRating}
            className={INPUT}
            required
          />
        </div>
        {BASIS_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`${id}-${f.key}`} className={LABEL}>
              {f.label}
            </label>
            <select
              id={`${id}-${f.key}`}
              name={f.key}
              defaultValue={limits[f.key]}
              className={INPUT}
            >
              <option value="TOTAL_DEPOSITS">Total deposits</option>
              <option value="NET_WORTH">Net worth</option>
            </select>
          </div>
        ))}
      </fieldset>
      {canManage && (
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? "Saving…" : "Save limits"}
        </button>
      )}
      {node}
    </form>
  );
}

export function BalanceFigureForm({ today }: { today: string }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const id = React.useId();
  const amount = (v: FormDataEntryValue | null) =>
    Number(String(v ?? "").replace(/,/g, ""));

  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fd = new FormData(form);
        setPending(true);
        const result = await addBalanceFigure({
          asOfDate: String(fd.get("asOfDate") ?? ""),
          totalDeposits: amount(fd.get("totalDeposits")),
          netWorth: amount(fd.get("netWorth")),
          source: String(fd.get("source") ?? ""),
        });
        setPending(false);
        if (!result.success) {
          show(result.error, "error");
          return;
        }
        form.reset();
        show("Figures saved.");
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
          defaultValue={today}
          className={INPUT}
          required
        />
      </div>
      <div>
        <label htmlFor={`${id}-dep`} className={LABEL}>
          Total deposits (₹)
        </label>
        <input
          id={`${id}-dep`}
          name="totalDeposits"
          inputMode="decimal"
          className={INPUT}
          required
        />
      </div>
      <div>
        <label htmlFor={`${id}-nw`} className={LABEL}>
          Net worth (₹)
        </label>
        <input
          id={`${id}-nw`}
          name="netWorth"
          inputMode="decimal"
          className={INPUT}
          required
        />
      </div>
      <div className="min-w-[14rem]">
        <label htmlFor={`${id}-src`} className={LABEL}>
          Source
        </label>
        <input
          id={`${id}-src`}
          name="source"
          placeholder="Audited balance sheet"
          className={INPUT}
        />
      </div>
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? "Saving…" : "Save figures"}
      </button>
      {node}
    </form>
  );
}
