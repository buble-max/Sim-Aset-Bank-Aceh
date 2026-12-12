"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Camera, ImageOff, Upload } from "lucide-react";
import { SurfaceCard } from "@/components/ui/primitives";

const MAX_CLIENT_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

interface AssetPhotoCardProps {
  assetId: string;
  assetCode: string;
  assetName: string;
  initialHasPhoto: boolean;
  initialPhotoUpdatedAt: number | null;
  canManagePhoto: boolean;
}

export function AssetPhotoCard({
  assetId,
  assetCode,
  assetName,
  initialHasPhoto,
  initialPhotoUpdatedAt,
  canManagePhoto,
}: AssetPhotoCardProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [hasPhoto, setHasPhoto] = useState(initialHasPhoto);
  const [version, setVersion] = useState<number>(initialPhotoUpdatedAt ?? 0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setNotice(null);

    if (file.size > MAX_CLIENT_BYTES) {
      setError("Ukuran file foto melebihi batas maksimal 2 MB.");
      e.target.value = "";
      return;
    }

    if (file.type && !ALLOWED_MIME.has(file.type)) {
      setError("Format foto harus JPEG, PNG, atau WebP.");
      e.target.value = "";
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("photo", file);

      const res = await fetch(`/api/assets/${assetId}/photo`, {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal mengunggah foto aset.");
        return;
      }

      setHasPhoto(true);
      setVersion(Date.now());
      setNotice("Foto aset berhasil diperbarui (EXIF dibersihkan & dikonversi ke WebP).");
      router.refresh();
    } catch {
      setError("Gagal menghubungi server saat mengunggah foto.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-[#006B3F]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-900">Foto Aset</h3>
        </div>
        <span className="font-mono text-[11px] text-slate-500">{assetCode}</span>
      </div>

      <div className="bg-slate-100">
        {hasPhoto ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={`/api/assets/${assetId}/photo?v=${version}`}
            alt={`Foto aset ${assetName}`}
            className="h-52 w-full object-cover"
          />
        ) : (
          <div className="flex h-44 flex-col items-center justify-center gap-2 px-4 text-center text-slate-500">
            <ImageOff className="h-8 w-8 text-slate-400" aria-hidden="true" />
            <p className="text-xs font-medium">Foto aset belum tersedia</p>
          </div>
        )}
      </div>

      {canManagePhoto && (
        <div className="space-y-3 p-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
            >
              {notice}
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="sr-only"
            aria-label="Pilih foto aset (JPEG, PNG, WebP maksimal 2 MB)"
          />

          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#006B3F] bg-emerald-50 px-4 py-2 text-xs font-semibold text-[#006B3F] hover:bg-emerald-100 disabled:opacity-60"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>
              {uploading
                ? "Memproses & Mengunggah..."
                : hasPhoto
                  ? "Ganti Foto Aset"
                  : "Unggah Foto Aset"}
            </span>
          </button>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Format JPEG/PNG/WebP maks. 2 MB. Foto ditampilkan pada halaman pindai QR publik —
            pastikan hanya memperlihatkan perangkat aset (tanpa layar login, ruangan sensitif, atau
            data nasabah).
          </p>
        </div>
      )}
    </SurfaceCard>
  );
}
