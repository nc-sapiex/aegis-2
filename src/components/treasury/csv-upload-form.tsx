"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { BUTTON, INPUT, LABEL, MUTED } from "./styles";
import { ErrorList, useStatusLine } from "./use-status-line";

type UploadResult =
  | { success: true; data: unknown }
  | { success: false; error: string; errors?: string[] };

export type UploadField =
  | { kind: "period"; name: string; label: string; defaultValue: string }
  | {
      kind: "select";
      name: string;
      label: string;
      options: { value: string; label: string }[];
    }
  | { kind: "date"; name: string; label: string; defaultValue: string };

/**
 * One CSV upload with a few extra fields. The action receives FormData with
 * the file under "file"; row errors come back as a list under the form.
 */
export function CsvUploadForm({
  action,
  fields = [],
  submitLabel,
  columnsHint,
  successText,
  onSuccess,
}: {
  action: (formData: FormData) => Promise<UploadResult>;
  fields?: UploadField[];
  submitLabel: string;
  columnsHint: string;
  successText: (data: unknown) => string;
  onSuccess?: (data: unknown) => void;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  const [errors, setErrors] = React.useState<string[]>([]);
  const formRef = React.useRef<HTMLFormElement>(null);
  const id = React.useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setErrors([]);
    const result = await action(new FormData(event.currentTarget));
    setPending(false);
    if (!result.success) {
      setErrors(result.errors ?? []);
      show(result.error, "error");
      return;
    }
    formRef.current?.reset();
    show(successText(result.data));
    onSuccess?.(result.data);
    router.refresh();
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      <div className="flex flex-wrap items-end gap-4">
        {fields.map((f) => (
          <div key={f.name} className="min-w-[10rem]">
            <label htmlFor={`${id}-${f.name}`} className={LABEL}>
              {f.label}
            </label>
            {f.kind === "select" ? (
              <select
                id={`${id}-${f.name}`}
                name={f.name}
                className={INPUT}
                required
              >
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`${id}-${f.name}`}
                name={f.name}
                type={f.kind === "date" ? "date" : "text"}
                defaultValue={f.defaultValue}
                pattern={f.kind === "period" ? "\\d{4}-Q[1-4]" : undefined}
                className={INPUT}
                required
              />
            )}
          </div>
        ))}
        <div className="min-w-[14rem]">
          <label htmlFor={`${id}-file`} className={LABEL}>
            CSV file
          </label>
          <input
            id={`${id}-file`}
            name="file"
            type="file"
            accept=".csv,text/csv"
            className={INPUT}
            required
          />
        </div>
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Uploading…" : submitLabel}
        </button>
      </div>
      <p className={`text-[12.5px] ${MUTED}`}>{columnsHint}</p>
      <ErrorList errors={errors} />
      {node}
    </form>
  );
}
