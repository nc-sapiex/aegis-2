"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  deleteInvestmentRecord,
  importInvestmentRegister,
} from "@/actions/treasury/register";
import { CsvUploadForm } from "./csv-upload-form";
import { LINK } from "./styles";
import { useStatusLine } from "./use-status-line";

export function RegisterImport({ defaultPeriod }: { defaultPeriod: string }) {
  return (
    <CsvUploadForm
      action={importInvestmentRegister}
      fields={[
        {
          kind: "period",
          name: "period",
          label: "Period (FY quarter, e.g. 2026-Q3)",
          defaultValue: defaultPeriod,
        },
      ]}
      submitLabel="Import register"
      columnsHint="Columns: security_name, isin, slr_category (SLR / NON_SLR), category (HTM / AFS / HFT), face_value, book_value, market_value, holding_form (SGL / CSGL / PHYSICAL / DEMAT), rating, maturity_date. The file replaces the register already held for that period."
      successText={(data) => {
        const d = data as { imported: number; replaced: number };
        return `Imported ${d.imported} holdings (replaced ${d.replaced}).`;
      }}
    />
  );
}

export function DeleteHoldingButton({
  id,
  label,
}: {
  id: string;
  label: string;
}) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, setPending] = React.useState(false);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        className={`${LINK} text-[12.5px] disabled:opacity-40`}
        aria-label={`Remove ${label}`}
        onClick={async () => {
          if (!window.confirm(`Remove ${label} from the register?`)) return;
          setPending(true);
          const result = await deleteInvestmentRecord(id);
          setPending(false);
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
