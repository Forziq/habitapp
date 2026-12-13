import type { ReactNode } from "react";
import { Card } from "./Card";

type Column = { label: string; className: string; end?: boolean };
type TableRow = { key: number; cells: ReactNode[]; muted?: boolean };

/** Desktop: a plain table on a card. The first cell names the row. */
export function DataTable({ label, columns, rows, className = "" }: { label: string; columns: Column[]; rows: TableRow[]; className?: string }) {
  const cell = "border-b border-line px-3.5 py-3 group-last/row:border-b-0";
  return (
    <Card className={`overflow-clip ${className}`}>
      <table aria-label={label} className="w-full table-fixed border-separate border-spacing-0 text-sm">
        <thead className="text-ink-3">
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col" className={`text-label border-b border-line px-3.5 py-2.5 ${column.end ? "text-right" : "text-left"} ${column.className}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={`group/row transition-colors duration-fast hover:bg-raised ${row.muted ? "text-ink-3" : ""}`}>
              {row.cells.map((content, index) =>
                index === 0 ? (
                  <th key={columns[index].label} scope="row" className={`${cell} text-left font-medium`}>{content}</th>
                ) : (
                  <td key={columns[index].label} className={`${cell} ${columns[index].end ? "text-right" : ""} ${row.muted ? "" : "text-ink-2"}`}>{content}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
