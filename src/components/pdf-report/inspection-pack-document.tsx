import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { PageFooter } from "./pdf-primitives/page-footer";
import { PageHeader } from "./pdf-primitives/page-header";
import {
  statusLabel,
  type InspectionPack,
  type PackCell,
  type PackSection,
} from "@/lib/inspection-pack";

/**
 * RBI Inspection Support Pack (SDD p69) as a PDF: a cover with the
 * component contents, then each component in SDD order. Built-in Helvetica
 * has no rupee glyph, so "₹" prints as "Rs. ".
 */

const INK = "#0F1A2E";
const MUTED = "#4B5A70";
const RULE = "#D3DBE4";

const styles = StyleSheet.create({
  page: {
    padding: 40,
    paddingBottom: 60,
    fontSize: 9,
    fontFamily: "Helvetica",
    color: INK,
  },
  coverTitle: { fontSize: 22, fontFamily: "Helvetica-Bold", marginTop: 80 },
  coverBank: { fontSize: 14, marginTop: 12 },
  coverMeta: { fontSize: 10, color: MUTED, marginTop: 6 },
  contentsHeading: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    marginTop: 36,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: INK,
  },
  contentsRow: {
    flexDirection: "row",
    paddingVertical: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
  },
  componentTitle: {
    fontSize: 14,
    fontFamily: "Helvetica-Bold",
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: INK,
  },
  componentMeta: { fontSize: 8, color: MUTED, marginTop: 4, marginBottom: 10 },
  sectionTitle: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    marginTop: 10,
    marginBottom: 4,
  },
  note: { fontSize: 9, color: MUTED, marginVertical: 6, lineHeight: 1.4 },
  factRow: {
    flexDirection: "row",
    paddingVertical: 2,
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
  },
  factLabel: { width: "45%", color: MUTED },
  factValue: { width: "55%" },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: INK,
    paddingBottom: 3,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
    paddingVertical: 3,
  },
  th: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: MUTED },
  td: { fontSize: 8 },
});

function pdfText(value: PackCell): string {
  if (value == null) return "—";
  return String(value).replace(/₹/g, "Rs. ");
}

function Section({ section }: { section: PackSection }) {
  if (section.kind === "note") {
    return <Text style={styles.note}>{pdfText(section.text)}</Text>;
  }
  if (section.kind === "facts") {
    return (
      <View wrap={false}>
        <Text style={styles.sectionTitle}>{section.title}</Text>
        {section.facts.map((f) => (
          <View key={f.label} style={styles.factRow}>
            <Text style={styles.factLabel}>{f.label}</Text>
            <Text style={styles.factValue}>{pdfText(f.value)}</Text>
          </View>
        ))}
      </View>
    );
  }
  const width = `${100 / section.columns.length}%`;
  return (
    <View>
      <Text style={styles.sectionTitle}>{section.title}</Text>
      <View style={styles.tableHeader} fixed>
        {section.columns.map((c) => (
          <Text
            key={c.key}
            style={[
              styles.th,
              { width, textAlign: c.align === "right" ? "right" : "left" },
            ]}
          >
            {c.header}
          </Text>
        ))}
      </View>
      {section.rows.length === 0 ? (
        <Text style={styles.note}>{section.emptyText}</Text>
      ) : (
        section.rows.map((row, i) => (
          <View key={i} style={styles.tableRow} wrap={false}>
            {section.columns.map((c) => (
              <Text
                key={c.key}
                style={[
                  styles.td,
                  {
                    width,
                    textAlign: c.align === "right" ? "right" : "left",
                    paddingRight: 4,
                  },
                ]}
              >
                {pdfText(row[c.key] ?? null)}
              </Text>
            ))}
          </View>
        ))
      )}
    </View>
  );
}

export function InspectionPackDocument({ pack }: { pack: InspectionPack }) {
  return (
    <Document
      title={`RBI Inspection Support Pack — FY ${pack.fiscalYearLabel}`}
      author={pack.bankName}
      creator="AEGIS Audit Platform"
    >
      <Page size="A4" style={styles.page}>
        <Text style={styles.coverTitle}>RBI Inspection Support Pack</Text>
        <Text style={styles.coverBank}>{pack.bankName}</Text>
        <Text style={styles.coverMeta}>
          Fiscal year {pack.fiscalYearLabel} · position as of {pack.asOfLabel}
        </Text>
        <Text style={styles.contentsHeading}>Contents</Text>
        {pack.components.map((c) => (
          <View key={c.def.id} style={styles.contentsRow}>
            <Text style={{ width: "6%" }}>{c.def.order}</Text>
            <Text style={{ width: "64%" }}>{c.def.title}</Text>
            <Text style={{ width: "30%", color: MUTED }}>
              {statusLabel(c.status)}
            </Text>
          </View>
        ))}
        <PageFooter
          bankName={pack.bankName}
          generatedAt={pack.generatedAtLabel}
        />
      </Page>
      {pack.components.map((c) => (
        <Page
          key={c.def.id}
          size="A4"
          style={styles.page}
          orientation="landscape"
        >
          <PageHeader bankName={pack.bankName} />
          <Text style={styles.componentTitle}>
            {c.def.order}. {c.def.title}
          </Text>
          <Text style={styles.componentMeta}>
            {c.def.content} Source: {c.def.dataSource}. Status:{" "}
            {statusLabel(c.status)}.
          </Text>
          {c.sections.map((s, i) => (
            <Section key={i} section={s} />
          ))}
          <PageFooter
            bankName={pack.bankName}
            generatedAt={pack.generatedAtLabel}
          />
        </Page>
      ))}
    </Document>
  );
}
