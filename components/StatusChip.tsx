import { STATUS } from "@/lib/owner";
export default function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] || { label: "In progress", color: "var(--mut)" };
  return <span className="badge" style={{ color: s.color }}>{s.label}</span>;
}
