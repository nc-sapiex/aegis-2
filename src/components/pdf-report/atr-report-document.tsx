/**
 * Action Taken Report PDF (SDD M19): one block per para, grouped under its
 * source report reference, for submission to RBI or the ACB.
 */

import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { PageHeader } from "./pdf-primitives/page-header";
import { PageFooter } from "./pdf-primitives/page-footer";
import type { AtrExportRecord } from "@/lib/atr-export";

const styles = StyleSheet.create({
  page: {
    paddingTop: 30,
    paddingHorizontal: 40,
    paddingBottom: 60,
    fontSize: 9,
    fontFamily: "Helvetica",
    color: "#0F1A2E",
  },
  title: { fontSize: 16, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  subtitle: { fontSize: 9, color: "#4B5A70", marginBottom: 14 },
  group: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    marginTop: 10,
    marginBottom: 6,
    paddingBottom: 3,
    borderBottomWidth: 1,
    borderBottomColor: "#0F1A2E",
  },
  para: {
    paddingVertical: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: "#D3DBE4",
  },
  paraHead: { flexDirection: "row", justifyContent: "space-between" },
  paraNo: { fontFamily: "Helvetica-Bold" },
  meta: { color: "#4B5A70", fontSize: 8 },
  label: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
    marginTop: 4,
    color: "#4B5A70",
  },
  text: { marginTop: 1, lineHeight: 1.35 },
  empty: { color: "#4B5A70", marginTop: 20 },
});

export interface AtrReportDocumentProps {
  bankName: string;
  generatedAt: string;
  scope: string;
  records: AtrExportRecord[];
}

export function AtrReportDocument({
  bankName,
  generatedAt,
  scope,
  records,
}: AtrReportDocumentProps) {
  const groups = new Map<string, AtrExportRecord[]>();
  for (const r of records) {
    const key = `${r.source} — ${r.referenceNo}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }

  return (
    <Document title={`Action Taken Report — ${bankName}`} author={bankName}>
      <Page size="A4" style={styles.page}>
        <PageHeader bankName={bankName} />
        <Text style={styles.title}>Action Taken Report</Text>
        <Text style={styles.subtitle}>
          {scope} · {records.length} para{records.length === 1 ? "" : "s"} · as
          of {generatedAt}
        </Text>

        {records.length === 0 && (
          <Text style={styles.empty}>No paras match this export.</Text>
        )}

        {[...groups.entries()].map(([group, paras]) => (
          <View key={group}>
            <Text style={styles.group}>{group}</Text>
            {paras.map((p, i) => (
              <View
                key={`${group}-${p.paraNo}-${i}`}
                style={styles.para}
                wrap={false}
              >
                <View style={styles.paraHead}>
                  <Text style={styles.paraNo}>
                    Para {p.paraNo || "—"} · {p.severity}
                    {p.riskCategory ? ` · ${p.riskCategory}` : ""}
                  </Text>
                  <Text style={styles.meta}>
                    {p.atrStatus} · received {p.dateReceived}
                    {p.responseDueDate
                      ? ` · due ${p.responseDueDate}`
                      : ""} · {p.ageDays} days
                    {p.overdue ? ` · overdue ${p.overdue}` : ""}
                  </Text>
                </View>
                <Text style={styles.label}>Observation</Text>
                <Text style={styles.text}>{p.observation}</Text>
                <Text style={styles.label}>Action taken</Text>
                <Text style={styles.text}>
                  {p.actionTaken || "Not yet drafted."}
                </Text>
                {p.actions ? (
                  <>
                    <Text style={styles.label}>Actions and owners</Text>
                    <Text style={styles.text}>{p.actions}</Text>
                  </>
                ) : null}
                {p.submittedOn ? (
                  <Text style={styles.meta}>
                    CAE approved {p.caeApprovedOn || "—"} · submitted{" "}
                    {p.submittedOn} (ref {p.submissionReference})
                    {p.acceptedOn ? ` · accepted ${p.acceptedOn}` : ""}
                  </Text>
                ) : null}
                {p.authorityComments ? (
                  <>
                    <Text style={styles.label}>Comments received</Text>
                    <Text style={styles.text}>{p.authorityComments}</Text>
                  </>
                ) : null}
              </View>
            ))}
          </View>
        ))}
        <PageFooter bankName={bankName} generatedAt={generatedAt} />
      </Page>
    </Document>
  );
}
