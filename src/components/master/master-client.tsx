"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Building2, Layers, MapPin, ShieldAlert, Users } from "lucide-react";
import type { DomainAccountStatus, DomainUserRole } from "@/domain/rbac";
import type { DomainUnitType } from "@/domain/unit-hierarchy";
import { RoleBadge, StatusBadge, SurfaceCard } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type TabKey = "units" | "locations" | "categories" | "users";

interface UnitItem {
  id: string;
  code: string;
  name: string;
  type: DomainUnitType;
  parentUnitId: string | null;
  parentUnit?: { code: string; name: string } | null;
  isActive: boolean;
}

interface LocationItem {
  id: string;
  unitId: string;
  code: string;
  name: string;
  floor: string | null;
  isActive: boolean;
  unit?: { code: string; name: string };
}

interface CategoryItem {
  id: string;
  code: string;
  name: string;
  defaultUsefulLifeYears: number;
  description: string | null;
}

interface UserItem {
  id: string;
  nip: string;
  name: string;
  email: string;
  role: DomainUserRole;
  isActive: boolean;
  accountStatus: DomainAccountStatus;
  createdById?: string | null;
  unit?: { code: string; name: string; type?: DomainUnitType };
}

export function MasterManagementClient({
  userRole,
  actorId,
}: {
  userRole: DomainUserRole;
  actorId: string;
}) {
  const isBranchAdmin = userRole === "ADMIN_CABANG";
  const [tab, setTab] = useState<TabKey>(isBranchAdmin ? "users" : "units");
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [selectedCreateRole, setSelectedCreateRole] = useState<DomainUserRole>(
    isBranchAdmin ? "STAF_KCP" : "STAF_UNIT"
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (isBranchAdmin) {
        const [lookupRes, usrRes] = await Promise.all([
          fetch("/api/lookups"),
          fetch("/api/master/users"),
        ]);
        const [lookupData, usrData] = await Promise.all([lookupRes.json(), usrRes.json()]);
        setUnits(lookupData.units ?? []);
        setUsers(usrData.users ?? []);
      } else {
        const [uRes, lRes, cRes, usrRes] = await Promise.all([
          fetch("/api/master/units"),
          fetch("/api/master/locations"),
          fetch("/api/master/categories"),
          fetch("/api/master/users"),
        ]);
        const [uData, lData, cData, usrData] = await Promise.all([
          uRes.json(),
          lRes.json(),
          cRes.json(),
          usrRes.json(),
        ]);
        setUnits(uData.units ?? []);
        setLocations(lData.locations ?? []);
        setCategories(cData.categories ?? []);
        setUsers(usrData.users ?? []);
      }
    } catch {
      setError("Gagal memuat data master.");
    } finally {
      setLoading(false);
    }
  }, [isBranchAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function submitJson(
    url: string,
    method: "POST" | "PATCH",
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setError(null);
    setNotice(null);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Permintaan ditolak oleh server.");
      return false;
    }
    setNotice(successMsg);
    await loadAll();
    return true;
  }

  async function handleCreateUnit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const ok = await submitJson(
      "/api/master/units",
      "POST",
      {
        code: String(fd.get("code") ?? ""),
        name: String(fd.get("name") ?? ""),
        type: String(fd.get("type") ?? "DIVISI"),
        parentUnitId: String(fd.get("parentUnitId") ?? "") || null,
        address: String(fd.get("address") ?? "") || null,
      },
      "Unit kerja berhasil ditambahkan."
    );
    if (ok) form.reset();
  }

  async function handleCreateLocation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const ok = await submitJson(
      "/api/master/locations",
      "POST",
      {
        unitId: String(fd.get("unitId") ?? ""),
        code: String(fd.get("code") ?? ""),
        name: String(fd.get("name") ?? ""),
        floor: String(fd.get("floor") ?? "") || null,
      },
      "Lokasi ruangan berhasil ditambahkan."
    );
    if (ok) form.reset();
  }

  async function handleCreateCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const ok = await submitJson(
      "/api/master/categories",
      "POST",
      {
        code: String(fd.get("code") ?? ""),
        name: String(fd.get("name") ?? ""),
        defaultUsefulLifeYears: Number(fd.get("defaultUsefulLifeYears") ?? 4),
        description: String(fd.get("description") ?? "") || null,
      },
      "Kategori aset berhasil ditambahkan."
    );
    if (ok) form.reset();
  }

  async function handleCreateUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const role = String(fd.get("role") ?? selectedCreateRole) as DomainUserRole;
    const isPending =
      isBranchAdmin && (role === "KEPALA_CABANG" || role === "KEPALA_KCP");
    const ok = await submitJson(
      "/api/master/users",
      "POST",
      {
        nip: String(fd.get("nip") ?? ""),
        name: String(fd.get("name") ?? ""),
        email: String(fd.get("email") ?? ""),
        password: String(fd.get("password") ?? ""),
        role,
        unitId: String(fd.get("unitId") ?? ""),
      },
      isPending
        ? `Akun ${role} berhasil dibuat dengan status MENUNGGU_AKTIVASI (menunggu aktivasi Admin Pusat/CLI).`
        : `Akun ${role} berhasil dibuat dan dicatat ke audit log.`
    );
    if (ok) form.reset();
  }

  const parentCandidates = units.filter(
    (u) => u.type === "KANTOR_PUSAT" || u.type === "KANTOR_CABANG"
  );

  const eligibleUnitsForRole = units.filter((u) => {
    if (selectedCreateRole === "ADMIN_CABANG" || selectedCreateRole === "KEPALA_CABANG") {
      return u.type === "KANTOR_CABANG";
    }
    if (selectedCreateRole === "KEPALA_KCP" || selectedCreateRole === "STAF_KCP") {
      return u.type === "KCP";
    }
    if (selectedCreateRole === "STAF_UNIT") {
      return u.type !== "KCP";
    }
    return true;
  });

  const tabs: { key: TabKey; label: string; icon: typeof Building2 }[] = isBranchAdmin
    ? [{ key: "users", label: `Pengguna Cabang & KCP (${users.length})`, icon: Users }]
    : [
        { key: "units", label: `Unit, Cabang & KCP (${units.length})`, icon: Building2 },
        { key: "locations", label: `Lokasi (${locations.length})`, icon: MapPin },
        { key: "categories", label: `Kategori (${categories.length})`, icon: Layers },
        { key: "users", label: `Pengguna (${users.length})`, icon: Users },
      ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setError(null);
                setNotice(null);
              }}
              className={cn(
                "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                tab === t.key
                  ? "bg-[#006B3F] text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">
          Memuat data master...
        </SurfaceCard>
      ) : (
        <>
          {!isBranchAdmin && tab === "units" && (
            <div className="grid gap-6 lg:grid-cols-3">
              <SurfaceCard className="p-5">
                <h2 className="text-base font-semibold text-slate-900">Tambah Unit / Cabang / KCP</h2>
                <form onSubmit={handleCreateUnit} className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="u-code" className="block text-xs font-medium text-slate-700">
                      Kode Unit
                    </label>
                    <input
                      id="u-code"
                      name="code"
                      required
                      placeholder="Mis. KCP-LMN atau KP-SDM"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="u-name" className="block text-xs font-medium text-slate-700">
                      Nama Unit
                    </label>
                    <input
                      id="u-name"
                      name="name"
                      required
                      placeholder="Nama divisi, cabang, atau KCP"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="u-type" className="block text-xs font-medium text-slate-700">
                      Tipe
                    </label>
                    <select
                      id="u-type"
                      name="type"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="DIVISI">Divisi / Bagian (Induk: Kantor Pusat)</option>
                      <option value="KANTOR_CABANG">Kantor Cabang</option>
                      <option value="KCP">KCP — Kantor Cabang Pembantu (Induk: Kantor Cabang)</option>
                      <option value="KANTOR_PUSAT">Kantor Pusat</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="u-parent" className="block text-xs font-medium text-slate-700">
                      Unit Induk (wajib untuk Divisi &amp; KCP)
                    </label>
                    <select
                      id="u-parent"
                      name="parentUnitId"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">— Tanpa Induk —</option>
                      {parentCandidates.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name} ({p.type.replace(/_/g, " ")})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="min-h-10 w-full cursor-pointer rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
                  >
                    Simpan Unit
                  </button>
                </form>
              </SurfaceCard>

              <SurfaceCard className="overflow-x-auto lg:col-span-2">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Kode</th>
                      <th className="px-4 py-3">Nama Unit</th>
                      <th className="px-4 py-3">Tipe</th>
                      <th className="px-4 py-3">Induk</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {units.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {u.code}
                        </td>
                        <td className="px-4 py-3 text-slate-800">{u.name}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {u.type.replace(/_/g, " ")}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {u.parentUnit?.code ?? "-"}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={u.isActive ? "AKTIF" : "NONAKTIF"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SurfaceCard>
            </div>
          )}

          {!isBranchAdmin && tab === "locations" && (
            <div className="grid gap-6 lg:grid-cols-3">
              <SurfaceCard className="p-5">
                <h2 className="text-base font-semibold text-slate-900">Tambah Lokasi Ruangan</h2>
                <form onSubmit={handleCreateLocation} className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="l-unit" className="block text-xs font-medium text-slate-700">
                      Unit Kerja
                    </label>
                    <select
                      id="l-unit"
                      name="unitId"
                      required
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} — {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="l-code" className="block text-xs font-medium text-slate-700">
                      Kode Lokasi
                    </label>
                    <input
                      id="l-code"
                      name="code"
                      required
                      placeholder="Mis. R-CS-01"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="l-name" className="block text-xs font-medium text-slate-700">
                      Nama Ruangan
                    </label>
                    <input
                      id="l-name"
                      name="name"
                      required
                      placeholder="Ruang Layanan Nasabah"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="l-floor" className="block text-xs font-medium text-slate-700">
                      Lantai (opsional)
                    </label>
                    <input
                      id="l-floor"
                      name="floor"
                      placeholder="Lantai 1"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-10 w-full cursor-pointer rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
                  >
                    Simpan Lokasi
                  </button>
                </form>
              </SurfaceCard>

              <SurfaceCard className="overflow-x-auto lg:col-span-2">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Unit</th>
                      <th className="px-4 py-3">Kode</th>
                      <th className="px-4 py-3">Nama Lokasi</th>
                      <th className="px-4 py-3">Lantai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {locations.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {l.unit?.code ?? "-"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {l.code}
                        </td>
                        <td className="px-4 py-3 text-slate-800">{l.name}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">{l.floor ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SurfaceCard>
            </div>
          )}

          {!isBranchAdmin && tab === "categories" && (
            <div className="grid gap-6 lg:grid-cols-3">
              <SurfaceCard className="p-5">
                <h2 className="text-base font-semibold text-slate-900">Tambah Kategori Aset</h2>
                <form onSubmit={handleCreateCategory} className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="c-code" className="block text-xs font-medium text-slate-700">
                      Kode (2-6 karakter)
                    </label>
                    <input
                      id="c-code"
                      name="code"
                      required
                      placeholder="Mis. KMN"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label htmlFor="c-name" className="block text-xs font-medium text-slate-700">
                      Nama Kategori
                    </label>
                    <input
                      id="c-name"
                      name="name"
                      required
                      placeholder="Perangkat Keamanan"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="c-life" className="block text-xs font-medium text-slate-700">
                      Masa Manfaat Default (Tahun)
                    </label>
                    <input
                      id="c-life"
                      name="defaultUsefulLifeYears"
                      type="number"
                      min={1}
                      max={50}
                      defaultValue={4}
                      required
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-10 w-full cursor-pointer rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
                  >
                    Simpan Kategori
                  </button>
                </form>
              </SurfaceCard>

              <SurfaceCard className="overflow-x-auto lg:col-span-2">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Kode</th>
                      <th className="px-4 py-3">Nama Kategori</th>
                      <th className="px-4 py-3">Masa Manfaat Default</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categories.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {c.code}
                        </td>
                        <td className="px-4 py-3 text-slate-800">{c.name}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                          {c.defaultUsefulLifeYears} tahun
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SurfaceCard>
            </div>
          )}

          {tab === "users" && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A16207]" aria-hidden="true" />
                {isBranchAdmin ? (
                  <p>
                    <strong>Kebijakan Segregation of Duties (Cabang):</strong> Admin Cabang hanya
                    dapat membuat <strong>KEPALA_CABANG</strong>, <strong>KEPALA_KCP</strong>{" "}
                    (berstatus <strong>MENUNGGU_AKTIVASI</strong> hingga diaktifkan Admin Pusat/CLI),
                    dan maks. 1 <strong>STAF_KCP</strong> aktif per KCP di bawah cabangnya.
                  </p>
                ) : (
                  <p>
                    <strong>Kebijakan Segregation of Duties (Pusat):</strong> Admin Pusat dapat
                    membuat <strong>STAF_UNIT</strong> dan <strong>ADMIN_CABANG</strong>, serta
                    mengaktifkan akun <strong>KEPALA_CABANG/KEPALA_KCP</strong> yang berstatus{" "}
                    <strong>MENUNGGU_AKTIVASI</strong> (otomatis menonaktifkan pejabat lama dalam
                    satu transaksi). Akun <strong>KEPALA_BAGIAN</strong>, <strong>AUDITOR</strong>,{" "}
                    <strong>KASIE</strong>, dan <strong>ADMIN_ASET</strong> dikelola via CLI (
                    <span className="font-mono">bun run user:privileged</span>).
                  </p>
                )}
              </div>

              <div className="grid gap-6 lg:grid-cols-3">
                <SurfaceCard className="p-5">
                  <h2 className="text-base font-semibold text-slate-900">
                    {isBranchAdmin ? "Tambah Pengguna Cabang / KCP" : "Tambah Akun Pengguna"}
                  </h2>
                  <form onSubmit={handleCreateUser} className="mt-4 space-y-3">
                    <div>
                      <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700">
                        Peran
                      </label>
                      <select
                        id="usr-role"
                        name="role"
                        value={selectedCreateRole}
                        onChange={(e) => setSelectedCreateRole(e.target.value as DomainUserRole)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        {isBranchAdmin ? (
                          <>
                            <option value="STAF_KCP">Staf KCP (Langsung Aktif)</option>
                            <option value="KEPALA_KCP">Kepala KCP (Menunggu Aktivasi Pusat)</option>
                            <option value="KEPALA_CABANG">
                              Kepala Cabang (Menunggu Aktivasi Pusat)
                            </option>
                          </>
                        ) : (
                          <>
                            <option value="STAF_UNIT">Staf Unit</option>
                            <option value="ADMIN_CABANG">Admin Cabang (1 per Cabang)</option>
                          </>
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="usr-nip" className="block text-xs font-medium text-slate-700">
                        NIP
                      </label>
                      <input
                        id="usr-nip"
                        name="nip"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="usr-name" className="block text-xs font-medium text-slate-700">
                        Nama Lengkap
                      </label>
                      <input
                        id="usr-name"
                        name="name"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="usr-email" className="block text-xs font-medium text-slate-700">
                        Email
                      </label>
                      <input
                        id="usr-email"
                        name="email"
                        type="email"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="usr-pass" className="block text-xs font-medium text-slate-700">
                        Password Awal (min. 8 karakter, huruf besar/kecil &amp; angka)
                      </label>
                      <input
                        id="usr-pass"
                        name="password"
                        type="password"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="usr-unit" className="block text-xs font-medium text-slate-700">
                        Unit Penempatan
                      </label>
                      <select
                        id="usr-unit"
                        name="unitId"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        {eligibleUnitsForRole.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.code} — {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="min-h-10 w-full cursor-pointer rounded-lg bg-[#006B3F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005230]"
                    >
                      Buat Akun
                    </button>
                  </form>
                </SurfaceCard>

                <SurfaceCard className="overflow-x-auto lg:col-span-2">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                      <tr>
                        <th className="px-4 py-3">NIP / Nama</th>
                        <th className="px-4 py-3">Peran</th>
                        <th className="px-4 py-3">Unit</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {users.map((usr) => {
                        const isSelf = usr.id === actorId;
                        const isPendingApproval = usr.accountStatus === "MENUNGGU_AKTIVASI";
                        const canHqActivatePending =
                          !isBranchAdmin &&
                          isPendingApproval &&
                          (usr.role === "KEPALA_CABANG" || usr.role === "KEPALA_KCP") &&
                          usr.createdById !== actorId;
                        const canHqToggle =
                          !isBranchAdmin &&
                          !isSelf &&
                          (usr.role === "STAF_UNIT" || usr.role === "ADMIN_CABANG");
                        const canBranchDeactivate =
                          isBranchAdmin &&
                          !isSelf &&
                          usr.isActive &&
                          (usr.role === "KEPALA_CABANG" ||
                            usr.role === "KEPALA_KCP" ||
                            usr.role === "STAF_KCP");
                        const canBranchActivateStaf =
                          isBranchAdmin && !isSelf && !usr.isActive && usr.role === "STAF_KCP";

                        return (
                          <tr key={usr.id}>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">{usr.name}</p>
                              <p className="font-mono text-xs text-slate-500">
                                {usr.nip} &middot; {usr.email}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <RoleBadge role={usr.role} />
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600">
                              {usr.unit?.code ?? "-"}
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge
                                status={
                                  usr.accountStatus ?? (usr.isActive ? "AKTIF" : "NONAKTIF")
                                }
                              />
                            </td>
                            <td className="px-4 py-3">
                              {canHqActivatePending ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitJson(
                                      `/api/master/users/${usr.id}`,
                                      "PATCH",
                                      { isActive: true },
                                      `Akun ${usr.role} berhasil diaktifkan (pejabat lama otomatis dinonaktifkan).`
                                    )
                                  }
                                  className="cursor-pointer rounded-md bg-[#006B3F] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#005230]"
                                >
                                  Aktifkan Pejabat
                                </button>
                              ) : canHqToggle ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitJson(
                                      `/api/master/users/${usr.id}`,
                                      "PATCH",
                                      { isActive: !usr.isActive },
                                      usr.isActive
                                        ? `Akun ${usr.role} dinonaktifkan & sesi dicabut.`
                                        : `Akun ${usr.role} diaktifkan kembali.`
                                    )
                                  }
                                  className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  {usr.isActive ? "Nonaktifkan" : "Aktifkan"}
                                </button>
                              ) : canBranchDeactivate ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitJson(
                                      `/api/master/users/${usr.id}`,
                                      "PATCH",
                                      { isActive: false },
                                      `Akun ${usr.role} dinonaktifkan & sesi dicabut.`
                                    )
                                  }
                                  className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  Nonaktifkan
                                </button>
                              ) : canBranchActivateStaf ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitJson(
                                      `/api/master/users/${usr.id}`,
                                      "PATCH",
                                      { isActive: true },
                                      "Akun Staf KCP diaktifkan kembali."
                                    )
                                  }
                                  className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  Aktifkan
                                </button>
                              ) : isPendingApproval ? (
                                <span className="text-xs text-amber-700">
                                  Menunggu Admin Pusat
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">Kelola via CLI</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </SurfaceCard>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
