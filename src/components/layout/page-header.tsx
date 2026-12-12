import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SurfaceCard } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function PageContainer({
  children,
  maxWidth = "7xl",
  className,
}: {
  children: ReactNode;
  maxWidth?: "6xl" | "7xl";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto min-w-0 w-full space-y-6",
        maxWidth === "6xl" ? "max-w-6xl" : "max-w-7xl",
        className
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        {eyebrow}
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{title}</h1>
        {description && (
          <p className="mt-1 text-sm text-slate-600">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export interface SummaryStatItem {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: ReactNode;
  tone?: "default" | "brand" | "warning" | "danger";
}

const TONE_VALUE_CLASS: Record<NonNullable<SummaryStatItem["tone"]>, string> = {
  default: "text-slate-900",
  brand: "text-[#006B3F]",
  warning: "text-amber-800",
  danger: "text-red-700",
};

export function SummaryStatGrid({
  items,
  columns = 4,
}: {
  items: SummaryStatItem[];
  columns?: 3 | 4;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2",
        columns === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"
      )}
    >
      {items.map((item) => (
        <SurfaceCard key={item.label} className="min-w-0 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-slate-600">
              {item.label}
            </span>
            {item.icon}
          </div>
          <p
            className={cn(
              "mt-2 truncate font-mono font-bold tabular-nums",
              String(item.value).length > 10 ? "text-lg sm:text-xl" : "text-xl sm:text-2xl",
              TONE_VALUE_CLASS[item.tone ?? "default"]
            )}
          >
            {item.value}
          </p>
          {item.sublabel && (
            <p className="mt-1 truncate text-xs text-slate-500">{item.sublabel}</p>
          )}
        </SurfaceCard>
      ))}
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  itemLabel = "data",
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextPageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Menampilkan <span className="font-mono font-semibold text-slate-900">{from}-{to}</span>{" "}
          dari <span className="font-mono font-semibold text-slate-900">{total}</span> {itemLabel}{" "}
          (Hal. <span className="font-mono font-semibold text-slate-900">{page}</span>/{totalPages})
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Baris:</span>
            <select
              aria-label="Jumlah baris per halaman"
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="min-h-11 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs sm:min-h-8"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:flex-none"
        >
          <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          <span>Sebelumnya</span>
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:flex-none"
        >
          <span>Berikutnya</span>
          <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
