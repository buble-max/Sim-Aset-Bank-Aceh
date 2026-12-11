"use client";

import { Printer } from "lucide-react";

export function PrintTriggerButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
    >
      <Printer className="h-4 w-4" aria-hidden="true" />
      <span>Cetak Label Sekarang</span>
    </button>
  );
}
