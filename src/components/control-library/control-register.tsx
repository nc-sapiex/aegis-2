"use client";

import * as React from "react";
import Link from "next/link";
import type {
  ControlFormOptions,
  ControlListRow,
} from "@/data-access/control-library";
import { formatDate } from "@/lib/utils";
import { ControlPanel, EMPTY_CONTROL } from "./control-panel";
import {
  CELL,
  HEADER_CELL,
  PRIMARY_BUTTON,
  TAG,
  humanize,
  useStatusLine,
} from "./ui";

/** The control library register: code | control | area | type | frequency | owner | tests. */
export function ControlRegister({
  controls,
  options,
  canManage,
}: {
  controls: ControlListRow[];
  options: ControlFormOptions;
  canManage: boolean;
}) {
  const [area, setArea] = React.useState("");
  const [showRetired, setShowRetired] = React.useState(false);
  const [keyOnly, setKeyOnly] = React.useState(false);
  const [panelOpen, setPanelOpen] = React.useState(false);
  const status = useStatusLine();

  const visible = controls.filter(
    (c) =>
      (showRetired || c.isActive) &&
      (!keyOnly || c.isKeyControl) &&
      (!area || c.processArea === area),
  );
  const areas = [...new Set(controls.map((c) => c.processArea))].sort();
  const keyCount = visible.filter((c) => c.isKeyControl).length;

  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 flex flex-wrap items-end justify-between gap-3 border-b border-[color:hsl(var(--foreground))] bg-[color:hsl(var(--background))] pb-2">
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))] tabular-nums">
          {visible.length} control{visible.length === 1 ? "" : "s"} · {keyCount}{" "}
          key
        </p>
        <div className="flex flex-wrap items-center gap-4 text-[13px]">
          <label className="flex items-center gap-2">
            Process area
            <select
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className="rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1 text-[13px]"
            >
              <option value="">All</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {humanize(a)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={keyOnly}
              onChange={(e) => setKeyOnly(e.target.checked)}
              className="accent-[color:hsl(var(--primary))]"
            />
            Key controls only
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={showRetired}
              onChange={(e) => setShowRetired(e.target.checked)}
              className="accent-[color:hsl(var(--primary))]"
            />
            Show retired
          </label>
          {canManage && (
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              className={PRIMARY_BUTTON}
            >
              New control
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          {controls.length === 0
            ? "No controls in the library yet."
            : "No controls match these filters."}
        </p>
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[color:hsl(var(--foreground))]">
              <th className={HEADER_CELL}>Code</th>
              <th className={HEADER_CELL}>Control objective</th>
              <th className={HEADER_CELL}>Area</th>
              <th className={HEADER_CELL}>Type</th>
              <th className={HEADER_CELL}>Frequency</th>
              <th className={HEADER_CELL}>Owner</th>
              <th className={HEADER_CELL}>Tests</th>
              <th className={HEADER_CELL}>Last tested</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => (
              <tr
                key={c.id}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={`${CELL} whitespace-nowrap tabular-nums`}>
                  <Link
                    href={`/controls/${c.id}`}
                    className="text-[color:hsl(var(--primary))] underline"
                  >
                    {c.controlCode}
                  </Link>
                  <div className="mt-1 flex gap-1">
                    {c.isKeyControl && (
                      <span
                        className={`${TAG} border-[color:hsl(var(--primary))] text-[color:hsl(var(--primary))]`}
                      >
                        Key
                      </span>
                    )}
                    {!c.isActive && (
                      <span
                        className={`${TAG} border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--muted-foreground))]`}
                      >
                        Retired
                      </span>
                    )}
                  </div>
                </td>
                <td className={CELL}>
                  {c.controlObjective ?? c.description}
                  {c.riskStatement && (
                    <div className="mt-1 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                      Mitigates: {c.riskStatement}
                    </div>
                  )}
                </td>
                <td className={CELL}>{humanize(c.processArea)}</td>
                <td className={CELL}>{humanize(c.controlType)}</td>
                <td className={CELL}>
                  {c.frequency === "TRANSACTION"
                    ? "Per transaction"
                    : humanize(c.frequency)}
                </td>
                <td className={CELL}>{c.owner ?? "—"}</td>
                <td className={`${CELL} tabular-nums`}>{c.procedureCount}</td>
                <td className={`${CELL} whitespace-nowrap tabular-nums`}>
                  {c.lastTestedDate ? formatDate(c.lastTestedDate) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {panelOpen && (
        <ControlPanel
          initial={EMPTY_CONTROL}
          options={options}
          onClose={() => setPanelOpen(false)}
          onStatus={status.show}
        />
      )}
      {status.node}
    </div>
  );
}
