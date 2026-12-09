"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { publishIracParameters } from "@/actions/irac/publish-parameters";
import type { IracParameters } from "@/lib/irac-engine";
import { PARAMETER_FIELDS, getParam, setParam } from "./parameter-fields";
import { BUTTON_PRIMARY, INPUT, MUTED, TABLE, TD, TH } from "./styles";
import { useStatusLine } from "./status-line";

export function IracParametersForm({
  initial,
  nextVersion,
}: {
  initial: IracParameters;
  nextVersion: number;
}) {
  const router = useRouter();
  const [params, setParams] = React.useState(initial);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const status = useStatusLine();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await publishIracParameters({ parameters: params, note });
    setBusy(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    setNote("");
    status.show(`Published version ${res.data.version}.`);
    router.refresh();
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-4"
      aria-label="Publish IRAC parameters"
    >
      <table className={TABLE}>
        <thead>
          <tr>
            <th className={TH}>Parameter</th>
            <th className={TH}>Value</th>
          </tr>
        </thead>
        <tbody>
          {PARAMETER_FIELDS.map((f, i) => {
            const id = `irac-${f.path.join("-")}`;
            const groupRow =
              i === 0 || PARAMETER_FIELDS[i - 1].group !== f.group ? (
                <tr key={`${id}-group`}>
                  <td
                    colSpan={2}
                    className="border-b border-[color:hsl(var(--border-strong))] pt-4 pb-1 text-[12px] tracking-[0.06em] uppercase"
                  >
                    {f.group}
                  </td>
                </tr>
              ) : null;
            return (
              <React.Fragment key={id}>
                {groupRow}
                <tr>
                  <td className={TD}>
                    <label htmlFor={id}>{f.label}</label>
                  </td>
                  <td className={TD}>
                    <span className="inline-flex items-center gap-2">
                      {f.unit === "₹" && <span className={MUTED}>₹</span>}
                      <input
                        id={id}
                        type="number"
                        step="any"
                        min={0}
                        required
                        value={getParam(params, f.path)}
                        onChange={(e) =>
                          setParams((p) =>
                            setParam(p, f.path, Number(e.target.value)),
                          )
                        }
                        className={`${INPUT} w-28 text-right`}
                      />
                      {f.unit !== "₹" && (
                        <span className={MUTED}>{f.unit}</span>
                      )}
                    </span>
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      <label className="flex flex-col gap-1 text-[13px]">
        <span>Confirmed against</span>
        <textarea
          required
          minLength={10}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="e.g. RBI Master Circular on IRAC for UCBs dated …, Board resolution …"
          className={`${INPUT} border-l-2 border-l-[color:hsl(var(--warning))]`}
        />
      </label>
      {error && (
        <p className="text-[13px] text-[color:hsl(var(--destructive))]">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
        {busy ? "Publishing…" : `Publish as version ${nextVersion}`}
      </button>
      <p className={`text-[12.5px] ${MUTED}`}>
        Runs already completed keep the values they used. New runs use the
        latest version.
      </p>
      {status.node}
    </form>
  );
}
