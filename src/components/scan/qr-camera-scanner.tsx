"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Camera, CameraOff, Search } from "lucide-react";
import { extractQrTokenFromScanText } from "@/application/scan/scan-whitelist";
import { SurfaceCard } from "@/components/ui/primitives";

export function QrCameraScanner({ isAuthenticated }: { isAuthenticated: boolean }) {
  const router = useRouter();
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  async function stopCamera() {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors if already stopped
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  async function startCamera() {
    setCameraError(null);

    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Kamera browser tidak tersedia. Pastikan halaman diakses melalui HTTPS (atau localhost) dan gunakan browser modern, atau gunakan input kode aset manual di bawah."
      );
      return;
    }

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("bas-qr-reader");
      scannerRef.current = scanner;
      setCameraActive(true);

      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async (decodedText) => {
          const token = extractQrTokenFromScanText(decodedText);
          if (!token) {
            setCameraError("QR yang dipindai bukan label resmi SIM Aset PT Bank Aceh Syariah.");
            return;
          }
          await stopCamera();
          router.push(`/scan/${token}`);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
    } catch {
      setCameraActive(false);
      setCameraError(
        "Izin kamera ditolak atau perangkat tidak memiliki kamera aktif. Gunakan kamera bawaan HP untuk memindai QR langsung atau gunakan input kode aset manual di bawah."
      );
    }
  }

  async function handleManualLookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setManualError(null);
    setSearching(true);

    try {
      const res = await fetch("/api/scan/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assetCode: manualCode.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        redirectUrl?: string;
      };
      if (!res.ok || !data.redirectUrl) {
        setManualError(data.error ?? "Kode aset tidak ditemukan.");
        return;
      }
      router.push(data.redirectUrl);
    } catch {
      setManualError("Gagal menghubungi server.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-5">
      <SurfaceCard className="p-5">
        <h1 className="text-lg font-bold text-slate-900">Pindai Label QR dengan Kamera</h1>
        <p className="mt-1 text-xs text-slate-600">
          Arahkan kamera ke stiker QR aset. Pemindaian in-app membutuhkan koneksi HTTPS (atau
          localhost). Anda juga selalu bisa memindai langsung dengan kamera bawaan HP.
        </p>

        {cameraError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#A16207]" aria-hidden="true" />
            <span>{cameraError}</span>
          </div>
        )}

        <div
          id="bas-qr-reader"
          className="mt-4 min-h-[240px] w-full overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-100 [&_video]:w-full [&_video]:object-cover"
        />

        <div className="mt-4 flex gap-3">
          {!cameraActive ? (
            <button
              type="button"
              onClick={() => void startCamera()}
              className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#006B3F] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005230]"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Aktifkan Kamera Scanner</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stopCamera()}
              className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <CameraOff className="h-4 w-4" aria-hidden="true" />
              <span>Hentikan Kamera</span>
            </button>
          )}
        </div>
      </SurfaceCard>

      {/* Manual Asset Code Fallback */}
      <SurfaceCard className="p-5">
        <h2 className="text-base font-semibold text-slate-900">Cadangan: Input Kode Aset Manual</h2>
        {isAuthenticated ? (
          <form onSubmit={handleManualLookup} className="mt-3 space-y-3">
            <p className="text-xs text-slate-600">
              Jika kamera tidak tersedia atau izin kamera ditolak, masukkan kode aset pada label
              (contoh: <span className="font-mono">BAS-ELK-2025-0001</span>).
            </p>
            {manualError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{manualError}</span>
              </div>
            )}
            <div>
              <label htmlFor="manual-code" className="block text-xs font-medium text-slate-700">
                Kode Aset
              </label>
              <input
                id="manual-code"
                type="text"
                required
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="BAS-ELK-2025-0001"
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-base uppercase sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#006B3F] bg-white px-4 py-2 text-sm font-semibold text-[#006B3F] hover:bg-emerald-50 disabled:opacity-60"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>{searching ? "Mencari..." : "Cari Aset dengan Kode"}</span>
            </button>
          </form>
        ) : (
          <div className="mt-2 space-y-3">
            <p className="text-xs text-slate-600">
              Pencarian manual berdasarkan kode aset hanya tersedia setelah Anda masuk, untuk
              mencegah enumerasi kode aset oleh pihak luar.
            </p>
            <Link
              href="/login?next=/scan"
              className="inline-flex min-h-11 items-center rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
            >
              Masuk untuk Pencarian Manual
            </Link>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
