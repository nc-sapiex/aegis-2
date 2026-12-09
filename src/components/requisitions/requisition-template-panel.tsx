"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import type { RequisitionTemplateItem } from "@/lib/requisition-rules";
import { saveRequisitionTemplate } from "@/actions/requisitions/template";
import {
  RegisterHeader,
  buttonClass,
  inputClass,
  itemCode,
  linkClass,
  primaryButtonClass,
  useStatusLine,
} from "./ui";

type Row = RequisitionTemplateItem & { key: string };

/**
 * Settings: the list every new pre-audit requisition starts from. Saved in
 * tenant settings; requisitions already started keep their own items.
 */
export function RequisitionTemplatePanel({
  items: initial,
  isDefault,
}: {
  items: RequisitionTemplateItem[];
  /** True while the bank has not saved its own list. */
  isDefault: boolean;
}) {
  const router = useRouter();
  const { show, line } = useStatusLine();
  const [rows, setRows] = React.useState<Row[]>(() =>
    initial.map((item, index) => ({ ...item, key: `row-${index}` })),
  );
  const [pending, startTransition] = React.useTransition();
  const nextKey = React.useRef(initial.length);

  function update(key: string, patch: Partial<RequisitionTemplateItem>) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function move(index: number, by: -1 | 1) {
    setRows((prev) => {
      const target = index + by;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function save() {
    startTransition(async () => {
      const result = await saveRequisitionTemplate({
        items: rows.map(({ title, description }) => ({ title, description })),
      });
      if (!result.success) {
        show(result.error, "error");
        return;
      }
      show(`Template saved with ${result.data.itemCount} items.`);
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="requisition-template-heading"
      className="space-y-3 border-t border-[color:hsl(var(--foreground))] pt-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h2
            id="requisition-template-heading"
            className="text-[17px] text-[color:hsl(var(--foreground))]"
          >
            Requisition template
          </h2>
          <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
            The documents and data a branch is asked for before fieldwork.
            {isDefault ? " This is the standard UCB list until you save." : ""}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={save}
          className={primaryButtonClass}
        >
          {pending ? "Saving…" : "Save template"}
        </button>
      </div>

      <RegisterHeader right="" />
      <ol>
        {rows.map((row, index) => (
          <li
            key={row.key}
            className="grid grid-cols-[64px_1fr_auto] gap-4 border-b border-[color:hsl(var(--border))] px-1.5 py-2.5"
          >
            <span className="pt-1.5 text-[13px] tabular-nums">
              {itemCode(index + 1)}
            </span>
            <div className="space-y-1.5">
              <input
                aria-label={`Template item ${index + 1} title`}
                value={row.title}
                onChange={(e) => update(row.key, { title: e.target.value })}
                className={inputClass}
              />
              <textarea
                aria-label={`Template item ${index + 1} description`}
                value={row.description}
                rows={2}
                onChange={(e) =>
                  update(row.key, { description: e.target.value })
                }
                className={inputClass}
              />
            </div>
            <div className="flex flex-col items-end gap-1 pt-1.5">
              <button
                type="button"
                className={linkClass}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                Up
              </button>
              <button
                type="button"
                className={linkClass}
                disabled={index === rows.length - 1}
                onClick={() => move(index, 1)}
              >
                Down
              </button>
              <button
                type="button"
                className={linkClass}
                onClick={() =>
                  setRows((prev) => prev.filter((r) => r.key !== row.key))
                }
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={cn(buttonClass)}
        onClick={() =>
          setRows((prev) => [
            ...prev,
            { key: `row-${nextKey.current++}`, title: "", description: "" },
          ])
        }
      >
        Add item
      </button>
      {line}
    </section>
  );
}
