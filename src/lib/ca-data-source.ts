/**
 * Continuous auditing data-source seam.
 *
 * Everything that brings operational data in produces a CaDataBatch: raw
 * header names and string rows for one domain and one business date. The
 * ingestion path (src/data-access/continuous-auditing.ts ingestCaBatch)
 * validates a batch against its domain schema and stores it the same way
 * whatever produced it.
 *
 * Today the only producer is a CSV file upload (csvUploadBatch). A live
 * CBS/LOS/AML connector is a CaDataSourceConnector whose fetch() returns the
 * same batch shape with its own sourceKind; scheduling it means calling
 * fetch() then ingestCaBatch() from a job before the rule run. Out of scope
 * for this wave (SDD M10 lists them; no customer system to connect to yet).
 */
import type { CaDomain } from "./ca-data-schemas";
import { parseCsvText } from "./loan-portfolio/csv-parser";

export interface CaDataBatch {
  domain: CaDomain;
  /** "FILE_UPLOAD", or a connector's kind such as "CBS_CONNECTOR". */
  sourceKind: string;
  /** File name, or a connector's description of the extract. */
  fileName: string;
  /** Business date the data describes, "YYYY-MM-DD". */
  asOfDate: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface CaDataSourceConnector {
  kind: string;
  label: string;
  domains: readonly CaDomain[];
  fetch(domain: CaDomain, asOfDate: string): Promise<CaDataBatch>;
}

export const FILE_UPLOAD_SOURCE = "FILE_UPLOAD";

/** Batch from an uploaded CSV file's text. */
export function csvUploadBatch(input: {
  domain: CaDomain;
  fileName: string;
  asOfDate: string;
  text: string;
}): CaDataBatch {
  const { headers, rows } = parseCsvText(input.text.replace(/^﻿/, ""));
  return {
    domain: input.domain,
    sourceKind: FILE_UPLOAD_SOURCE,
    fileName: input.fileName,
    asOfDate: input.asOfDate,
    headers,
    rows,
  };
}
