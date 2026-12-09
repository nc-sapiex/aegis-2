import type { NumberedAgendaSection } from "@/lib/governance-agenda";
import { g } from "./styles";
import { StateWord } from "./state-word";

/** One agenda pack section: figures line, then its register. */
export function AgendaSectionView({
  section,
  maxRows,
}: {
  section: NumberedAgendaSection;
  maxRows?: number;
}) {
  const rows = maxRows ? section.rows.slice(0, maxRows) : section.rows;
  return (
    <section aria-labelledby={`sec-${section.key}`} className="space-y-2">
      <div className={g.sectionTitle}>
        <h2 id={`sec-${section.key}`} className="text-[16px] font-semibold">
          {section.number}. {section.title}
        </h2>
        <p className={g.meta}>
          {section.source}
          {section.status === "not_connected" && (
            <>
              {" · "}
              <StateWord tone="muted">Not connected</StateWord>
            </>
          )}
        </p>
      </div>
      {section.figures.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 tabular-nums">
          {section.figures.map((f) => (
            <div key={f.label}>
              <dt className={g.meta}>{f.label}</dt>
              <dd className="text-[17px]">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className={g.table}>
            <thead>
              <tr>
                {section.columns.map((c) => (
                  <th key={c} scope="col" className={g.th}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j} className={g.td}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {maxRows && section.rows.length > maxRows && (
            <p className={g.meta}>
              {section.rows.length - maxRows} more in the agenda pack.
            </p>
          )}
        </div>
      ) : (
        section.status === "empty" && (
          <p className={g.meta}>Nothing to report.</p>
        )
      )}
      {section.note && <p className={g.meta}>{section.note}</p>}
    </section>
  );
}
