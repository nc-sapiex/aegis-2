import { Text, Section } from "@react-email/components";
import { EmailBaseLayout } from "../components/email-base-layout";
import { CtaButton } from "../components/cta-button";

interface RequisitionSentEmailProps {
  bankName: string;
  appUrl: string;
  recipientName: string;
  branchName: string;
  dueDate: string;
  itemCount: number;
  requisitionUrl: string;
}

/**
 * Sent to each Branch Head assigned to the branch when the lead auditor sends
 * the pre-audit data requisition (SDD M2).
 */
export function RequisitionSentEmail({
  bankName,
  appUrl,
  recipientName,
  branchName,
  dueDate,
  itemCount,
  requisitionUrl,
}: RequisitionSentEmailProps) {
  return (
    <EmailBaseLayout
      bankName={bankName}
      appUrl={appUrl}
      previewText={`Pre-audit data requisition for ${branchName}, due ${dueDate}`}
    >
      <Text style={headingStyle}>Pre-audit data requisition</Text>

      {recipientName && <Text style={bodyStyle}>Dear {recipientName},</Text>}

      <Text style={bodyStyle}>
        The internal audit team has asked {branchName} for the documents and
        data listed in AEGIS before fieldwork begins.
      </Text>

      <Section style={detailsBoxStyle}>
        <Text style={metaStyle}>
          <strong>Branch:</strong> {branchName}
        </Text>
        <Text style={metaStyle}>
          <strong>Items requested:</strong> {itemCount}
        </Text>
        <Text style={metaStyle}>
          <strong>Due date:</strong> {dueDate}
        </Text>
      </Section>

      <CtaButton href={requisitionUrl} text="Open the requisition" />

      <Text style={instructionStyle}>
        For each item, attach the file and mark it Submitted, or mark it Not
        available with a reason. The auditor will accept each item or return it
        with a remark.
      </Text>
    </EmailBaseLayout>
  );
}

export function getRequisitionSentSubject(
  bankName: string,
  branchName: string,
  dueDate: string,
): string {
  return `[${bankName}] Pre-audit data requisition for ${branchName} — due ${dueDate}`;
}

const headingStyle: React.CSSProperties = {
  fontSize: "20px",
  fontWeight: "bold",
  color: "#1e293b",
  margin: "0 0 16px 0",
};

const bodyStyle: React.CSSProperties = {
  fontSize: "14px",
  color: "#1e293b",
  lineHeight: "1.5",
};

const detailsBoxStyle: React.CSSProperties = {
  backgroundColor: "#f8fafc",
  borderRadius: "8px",
  padding: "16px",
  border: "1px solid #e2e8f0",
};

const metaStyle: React.CSSProperties = {
  fontSize: "13px",
  color: "#475569",
  margin: "4px 0",
};

const instructionStyle: React.CSSProperties = {
  fontSize: "13px",
  color: "#64748b",
  lineHeight: "1.5",
};
