"use client";

import { useRouter } from "next/navigation";
import { runReconciliation } from "@/actions/treasury/reconciliation";
import { CsvUploadForm } from "./csv-upload-form";

export function ReconciliationForm({
  defaultPeriod,
  defaultDate,
}: {
  defaultPeriod: string;
  defaultDate: string;
}) {
  const router = useRouter();
  return (
    <CsvUploadForm
      action={runReconciliation}
      fields={[
        {
          kind: "period",
          name: "period",
          label: "Register period",
          defaultValue: defaultPeriod,
        },
        {
          kind: "select",
          name: "source",
          label: "Statement",
          options: [
            { value: "SGL", label: "SGL (RBI)" },
            { value: "CSGL", label: "CSGL (custodian)" },
          ],
        },
        {
          kind: "date",
          name: "statementDate",
          label: "Statement date",
          defaultValue: defaultDate,
        },
      ]}
      submitLabel="Reconcile"
      columnsHint="Columns: isin, face_value. Face values are summed per ISIN on both sides and compared to the paisa."
      successText={() => "Reconciled."}
      onSuccess={(data) =>
        router.push(`/treasury/reconciliation/${(data as { id: string }).id}`)
      }
    />
  );
}
