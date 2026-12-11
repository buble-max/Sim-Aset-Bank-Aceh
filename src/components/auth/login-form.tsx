"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2, Lock, User } from "lucide-react";

interface LoginFormProps {
  nextPath: string;
  showDemoHint: boolean;
}

export function LoginForm({ nextPath, showDemoHint }: LoginFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };

      if (!res.ok) {
        setError(data.error ?? "Gagal masuk ke sistem. Periksa kembali kredensial Anda.");
        return;
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Koneksi ke server gagal. Periksa jaringan Anda lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div>
        <label htmlFor="identifier" className="block text-sm font-medium text-slate-800">
          Email atau NIP
        </label>
        <div className="relative mt-1.5">
          <User
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="nama@bankaceh.co.id atau NIP"
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006B3F] focus:outline-none focus:ring-2 focus:ring-[#006B3F]/20"
          />
        </div>
      </div>

      <div>
        <label htmlFor="password" className="block text-sm font-medium text-slate-800">
          Password
        </label>
        <div className="relative mt-1.5">
          <Lock
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Masukkan password Anda"
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006B3F] focus:outline-none focus:ring-2 focus:ring-[#006B3F]/20"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#006B3F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#005230] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Memverifikasi...</span>
          </>
        ) : (
          <>
            <span>Masuk ke SIM Aset</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </>
        )}
      </button>

      {showDemoHint && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-slate-700">
          <p className="font-semibold text-[#A16207]">Mode Pengembangan — Akun Dummy (Seed)</p>
          <p className="mt-1 text-slate-600">
            Gunakan email dummy <span className="font-mono">admin@demo.bankaceh.local</span>,{" "}
            <span className="font-mono">staf@demo.bankaceh.local</span>,{" "}
            <span className="font-mono">kabag@demo.bankaceh.local</span>, atau{" "}
            <span className="font-mono">auditor@demo.bankaceh.local</span> (password ada di{" "}
            <span className="font-mono">prisma/seed.ts</span>). Kotak ini tidak tampil pada produksi.
          </p>
        </div>
      )}
    </form>
  );
}
