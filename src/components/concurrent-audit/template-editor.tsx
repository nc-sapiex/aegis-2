"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  SCOPE_AREAS,
  SCOPE_AREA_LABELS,
  scopeAreaLabel,
  type ScopeArea,
} from "@/lib/concurrent-audit-engine";
import {
  loadStandardConcurrentTemplates,
  saveConcurrentTemplate,
} from "@/actions/concurrent-audit/templates";

export interface EditableTemplate {
  id: string;
  scopeArea: string;
  name: string;
  description: string | null;
  isActive: boolean;
  checkpoints: { code: string; text: string }[];
}

interface FormState {
  templateId?: string;
  scopeArea: ScopeArea;
  name: string;
  description: string;
  isActive: boolean;
  checkpoints: { code: string; text: string }[];
}

const inputClass =
  "rounded-[2px] border border-[color:var(--border-strong)] px-2 py-1.5 text-[14px]";
const labelClass =
  "grid gap-1 text-[12.5px] text-[color:var(--muted-foreground)]";

function toForm(t: EditableTemplate | null): FormState {
  if (!t) {
    return {
      scopeArea: "CASH",
      name: "",
      description: "",
      isActive: true,
      checkpoints: [{ code: "", text: "" }],
    };
  }
  return {
    templateId: t.id,
    scopeArea: (SCOPE_AREAS as readonly string[]).includes(t.scopeArea)
      ? (t.scopeArea as ScopeArea)
      : "CASH",
    name: t.name,
    description: t.description ?? "",
    isActive: t.isActive,
    checkpoints: t.checkpoints.length
      ? t.checkpoints
      : [{ code: "", text: "" }],
  };
}

export function TemplateEditor({
  templates,
}: {
  templates: EditableTemplate[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<FormState>(toForm(null));
  const [message, setMessage] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (t: EditableTemplate | null) => {
    setForm(toForm(t));
    setEditing(t ? t.id : "new");
    setMessage(null);
  };

  const setCheckpoint = (
    i: number,
    patch: Partial<{ code: string; text: string }>,
  ) =>
    setForm((f) => ({
      ...f,
      checkpoints: f.checkpoints.map((c, j) =>
        j === i ? { ...c, ...patch } : c,
      ),
    }));

  const save = async () => {
    setBusy(true);
    const res = await saveConcurrentTemplate({
      templateId: form.templateId,
      scopeArea: form.scopeArea,
      name: form.name,
      description: form.description || null,
      isActive: form.isActive,
      checkpoints: form.checkpoints.filter((c) => c.code || c.text),
    });
    setBusy(false);
    if (!res.success) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setEditing(null);
    setMessage({ text: `Saved ${form.name}`, error: false });
    router.refresh();
  };

  const loadStandard = async () => {
    setBusy(true);
    const res = await loadStandardConcurrentTemplates();
    setBusy(false);
    if (!res.success) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setMessage({
      text:
        res.data.created === 0
          ? "All standard templates are already loaded"
          : `Loaded ${res.data.created} standard template${res.data.created === 1 ? "" : "s"}`,
      error: false,
    });
    router.refresh();
  };

  const formView = (
    <div className="grid gap-3 border-t border-[color:var(--border)] px-1.5 py-3">
      <div className="grid gap-3 md:grid-cols-[14rem_1fr_auto]">
        <label className={labelClass}>
          Scope area
          <select
            value={form.scopeArea}
            onChange={(e) =>
              setForm({ ...form, scopeArea: e.target.value as ScopeArea })
            }
            className={inputClass}
          >
            {SCOPE_AREAS.map((a) => (
              <option key={a} value={a}>
                {SCOPE_AREA_LABELS[a]}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Name
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2 self-end pb-2 text-[13px]">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
          />
          Active
        </label>
      </div>
      <label className={labelClass}>
        Coverage guidance
        <textarea
          rows={2}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          className={inputClass}
        />
      </label>
      <fieldset className="grid gap-2">
        <legend className="text-[12.5px] text-[color:var(--muted-foreground)]">
          Checkpoints
        </legend>
        {form.checkpoints.map((c, i) => (
          <div
            key={i}
            className="grid grid-cols-[7rem_1fr_auto] items-center gap-2"
          >
            <input
              aria-label={`Checkpoint ${i + 1} code`}
              value={c.code}
              onChange={(e) => setCheckpoint(i, { code: e.target.value })}
              className={cn(inputClass, "tabular-nums")}
            />
            <input
              aria-label={`Checkpoint ${i + 1} text`}
              value={c.text}
              onChange={(e) => setCheckpoint(i, { text: e.target.value })}
              className={inputClass}
            />
            <button
              type="button"
              onClick={() =>
                setForm((f) => ({
                  ...f,
                  checkpoints: f.checkpoints.filter((_, j) => j !== i),
                }))
              }
              className="text-[12.5px] text-[color:var(--destructive)] underline"
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setForm((f) => ({
              ...f,
              checkpoints: [...f.checkpoints, { code: "", text: "" }],
            }))
          }
          className="justify-self-start text-[13px] text-[color:var(--primary)] underline"
        >
          Add checkpoint
        </button>
      </fieldset>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="rounded-[2px] border border-[color:var(--primary)] bg-[color:var(--primary)] px-3 py-1.5 text-[13px] text-[color:var(--primary-foreground)] disabled:opacity-50"
        >
          Save template
        </button>
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="text-[13px] text-[color:var(--muted-foreground)] underline"
        >
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => open(null)}
          className="rounded-[2px] border border-[color:var(--border-strong)] px-3 py-1.5 text-[13px]"
        >
          New template
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void loadStandard()}
          className="rounded-[2px] border border-[color:var(--border-strong)] px-3 py-1.5 text-[13px] disabled:opacity-50"
        >
          Load RBI-aligned templates
        </button>
      </div>

      {message && (
        <p
          role="status"
          className={cn(
            "text-[13px]",
            message.error
              ? "text-[color:var(--destructive)]"
              : "text-[color:var(--muted-foreground)]",
          )}
        >
          {message.text}
        </p>
      )}

      {editing === "new" && formView}

      <div className="border-t border-[color:var(--foreground)]">
        {templates.length === 0 && (
          <p className="py-3 text-[13px] text-[color:var(--muted-foreground)]">
            No scope templates yet. Load the RBI-aligned set to start.
          </p>
        )}
        {templates.map((t) => (
          <div key={t.id} className="border-b border-[color:var(--border)]">
            <div className="grid grid-cols-[12rem_1fr_auto] items-baseline gap-4 px-1.5 py-2.5">
              <div>
                <div className="text-[13px] font-medium">
                  {scopeAreaLabel(t.scopeArea)}
                </div>
                <span
                  className={cn(
                    "text-[11px] tracking-wide uppercase",
                    t.isActive
                      ? "text-[color:var(--success)]"
                      : "text-[color:var(--muted-foreground)]",
                  )}
                >
                  {t.isActive ? "Active" : "Inactive"}
                </span>
              </div>
              <div>
                <div className="text-[16px]">{t.name}</div>
                <div className="text-[12.5px] text-[color:var(--muted-foreground)]">
                  {t.checkpoints.length} checkpoint
                  {t.checkpoints.length === 1 ? "" : "s"}
                  {t.description && ` · ${t.description}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => (editing === t.id ? setEditing(null) : open(t))}
                className="text-[13px] text-[color:var(--primary)] underline"
              >
                {editing === t.id ? "Close" : "Edit"}
              </button>
            </div>
            {editing === t.id && formView}
          </div>
        ))}
      </div>
    </div>
  );
}
