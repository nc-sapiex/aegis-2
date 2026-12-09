import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import type { AgendaPack } from "@/lib/governance-agenda";
import { formatDay } from "@/lib/governance-agenda";
import { PageFooter } from "@/components/pdf-report/pdf-primitives/page-footer";

/**
 * ACB agenda pack as a PDF. Ink on white, rules not boxes (DESIGN.md);
 * Helvetica has no rupee glyph, so amounts print as "Rs.".
 */

const INK = "#0F1A2E";
const MUTED = "#4B5A70";
const RULE = "#D3DBE4";

const s = StyleSheet.create({
  page: {
    paddingTop: 40,
    paddingBottom: 60,
    paddingHorizontal: 40,
    fontSize: 9,
    color: INK,
    fontFamily: "Helvetica",
  },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  meta: { fontSize: 9, color: MUTED, marginBottom: 2 },
  contents: { marginTop: 14, borderTopWidth: 1, borderTopColor: INK },
  contentsRow: {
    flexDirection: "row",
    paddingVertical: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
  },
  section: { marginTop: 18 },
  sectionHead: {
    borderTopWidth: 1,
    borderTopColor: INK,
    paddingTop: 6,
    marginBottom: 4,
  },
  sectionTitle: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  source: { fontSize: 8, color: MUTED, marginTop: 2 },
  figures: { flexDirection: "row", flexWrap: "wrap", marginVertical: 6 },
  figure: { width: "25%", paddingVertical: 3, paddingRight: 6 },
  figureValue: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  figureLabel: { fontSize: 7.5, color: MUTED },
  table: { marginTop: 4 },
  headRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: INK,
    paddingBottom: 3,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
    paddingVertical: 3,
  },
  cell: { flex: 1, paddingRight: 4 },
  wide: { flex: 2.4, paddingRight: 4 },
  headCell: { fontSize: 7.5, color: MUTED, fontFamily: "Helvetica-Bold" },
  note: { fontSize: 8, color: MUTED, marginTop: 4 },
});

const pdfText = (v: string | number) => String(v).replace(/₹/g, "Rs. ");

export function AgendaPackPdf({
  pack,
  bankName,
}: {
  pack: AgendaPack;
  bankName: string;
}) {
  return (
    <Document title={`${pack.title} — ${pack.committeeName}`}>
      <Page size="A4" style={s.page}>
        <Text style={s.title}>{pack.title}</Text>
        <Text style={s.meta}>
          {bankName} · {pack.committeeName}
        </Text>
        <Text style={s.meta}>
          {pack.periodLabel}
          {pack.meetingDate
            ? ` · Meeting on ${formatDay(pack.meetingDate)}`
            : ""}
        </Text>
        <Text style={s.meta}>
          Assembled from live data on {formatDay(pack.generatedAt)}
          {pack.generatedBy ? ` by ${pack.generatedBy}` : ""}
        </Text>

        <View style={s.contents}>
          {pack.sections.map((sec) => (
            <View key={sec.key} style={s.contentsRow}>
              <Text style={{ width: 24 }}>{sec.number}.</Text>
              <Text style={{ flex: 1 }}>{sec.title}</Text>
              <Text style={{ color: MUTED }}>
                {sec.status === "ready"
                  ? `${sec.rows.length} rows`
                  : sec.status === "empty"
                    ? "Nothing to report"
                    : "Not connected"}
              </Text>
            </View>
          ))}
        </View>

        {pack.sections.map((sec) => (
          <View key={sec.key} style={s.section} wrap>
            <View style={s.sectionHead} minPresenceAhead={40}>
              <Text style={s.sectionTitle}>
                {sec.number}. {sec.title}
              </Text>
              <Text style={s.source}>{sec.source}</Text>
            </View>

            {sec.figures.length > 0 && (
              <View style={s.figures}>
                {sec.figures.map((f) => (
                  <View key={f.label} style={s.figure}>
                    <Text style={s.figureValue}>{pdfText(f.value)}</Text>
                    <Text style={s.figureLabel}>{f.label}</Text>
                  </View>
                ))}
              </View>
            )}

            {sec.rows.length > 0 && (
              <View style={s.table}>
                <View style={s.headRow}>
                  {sec.columns.map((c, i) => (
                    <Text
                      key={c}
                      style={[i === 1 ? s.wide : s.cell, s.headCell]}
                    >
                      {c}
                    </Text>
                  ))}
                </View>
                {sec.rows.map((r, ri) => (
                  <View key={ri} style={s.row} wrap={false}>
                    {r.map((v, i) => (
                      <Text key={i} style={i === 1 ? s.wide : s.cell}>
                        {pdfText(v)}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            )}

            {sec.status === "empty" && (
              <Text style={s.note}>Nothing to report for this item.</Text>
            )}
            {sec.note && <Text style={s.note}>{sec.note}</Text>}
          </View>
        ))}

        <PageFooter
          bankName={bankName}
          generatedAt={formatDay(pack.generatedAt)}
        />
      </Page>
    </Document>
  );
}
