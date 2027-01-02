"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { PokoAppShell } from "@/components/PokoAppShell";
import {
  getSavedConnectedDevices,
  getActiveSessionName,
  setActiveSessionName,
  ConnectedDeviceItem,
} from "@/lib/wahaClient";
import {
  Users,
  ShieldAlert,
  Paperclip,
  CheckCircle2,
  AlertTriangle,
  Play,
  RefreshCw,
  Search,
  Loader2,
} from "lucide-react";

interface WhatsAppGroupItem {
  id: string;
  name: string;
  participantsCount?: number;
  announce?: boolean;
}

function parseRandomDelayMs(range: string): number {
  const parts = range.split("-").map((n) => parseInt(n.trim(), 10));
  const min = Number.isFinite(parts[0]) ? parts[0] : 5;
  const max = Number.isFinite(parts[1]) ? parts[1] : min;
  const sec = min + Math.random() * Math.max(0, max - min);
  return Math.round(sec * 1000);
}

export default function BroadcastPage() {
  const [devices, setDevices] = useState<ConnectedDeviceItem[]>([]);
  const [selectedSession, setSelectedSession] = useState("default");
  const [campaignName, setCampaignName] = useState("");
  const [targetAudience, setTargetAudience] = useState("whatsapp-group");
  const [delaySec, setDelaySec] = useState("8-15");
  const [messageTemplate, setMessageTemplate] = useState("");
  const [manualTargets, setManualTargets] = useState("");

  // WhatsApp Groups state
  const [groups, setGroups] = useState<WhatsAppGroupItem[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupSearch, setGroupSearch] = useState("");
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [syncingGroups, setSyncingGroups] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupsUpdatedAt, setGroupsUpdatedAt] = useState<string | null>(null);

  // Attachment & dispatch state
  const [showAttachment, setShowAttachment] = useState(false);
  const [fileUrl, setFileUrl] = useState("");
  const [sending, setSending] = useState(false);
  const [dispatchLog, setDispatchLog] = useState<{
    sent: number;
    total: number;
    failed: number;
    statusText: string;
  } | null>(null);

  useEffect(() => {
    const syncDevices = () => {
      setDevices(getSavedConnectedDevices());
      setSelectedSession(getActiveSessionName());
    };
    syncDevices();
    window.addEventListener("pokobot-waha-updated", syncDevices);
    return () => window.removeEventListener("pokobot-waha-updated", syncDevices);
  }, []);

  const loadGroups = useCallback(async (session: string, forceRefresh = false) => {
    if (!session) return;
    if (forceRefresh) setSyncingGroups(true);
    else setLoadingGroups(true);
    setGroupError(null);

    try {
      const res = forceRefresh
        ? await fetch("/api/waha", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "fetch_groups", session }),
          })
        : await fetch(`/api/waha?action=groups&session=${encodeURIComponent(session)}`, {
            cache: "no-store",
          });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        setGroupError(data?.error || "Gagal mengambil daftar grup WhatsApp.");
        return;
      }

      const list: WhatsAppGroupItem[] = Array.isArray(data?.groups) ? data.groups : [];
      setGroups(list);
      setGroupsUpdatedAt(data?.updatedAt || null);
      setSelectedGroupIds((prev) => prev.filter((id) => list.some((g) => g.id === id)));
    } catch (err: any) {
      setGroupError(err?.message || "Koneksi ke gateway terputus.");
    } finally {
      setLoadingGroups(false);
      setSyncingGroups(false);
    }
  }, []);

  useEffect(() => {
    if (targetAudience === "whatsapp-group") {
      loadGroups(selectedSession, false);
    }
  }, [targetAudience, selectedSession, loadGroups]);

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) => g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)
    );
  }, [groups, groupSearch]);

  const toggleGroup = (id: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    const ids = filteredGroups.map((g) => g.id);
    setSelectedGroupIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const handleSendBroadcast = async () => {
    let recipients: { chatId: string; name: string }[] = [];

    if (targetAudience === "whatsapp-group") {
      recipients = selectedGroupIds.map((id) => ({
        chatId: id,
        name: groups.find((g) => g.id === id)?.name || id,
      }));
    } else if (targetAudience === "manual") {
      recipients = manualTargets
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((target) => ({ chatId: target, name: target }));
    }

    if (recipients.length === 0) {
      setDispatchLog({
        sent: 0,
        total: 0,
        failed: 0,
        statusText:
          targetAudience === "whatsapp-group"
            ? "Pilih minimal satu Grup WhatsApp terlebih dahulu."
            : "Masukkan minimal satu nomor atau ID grup (@g.us) tujuan.",
      });
      return;
    }

    if (!messageTemplate.trim() && !fileUrl.trim()) {
      setDispatchLog({
        sent: 0,
        total: recipients.length,
        failed: 0,
        statusText: "Isi pesan atau URL lampiran file/gambar terlebih dahulu.",
      });
      return;
    }

    setSending(true);
    let sent = 0;
    let failed = 0;

    for (let i = 0; i < recipients.length; i++) {
      const target = recipients[i];
      const renderedText = messageTemplate
        .replace(/\{\{nama\}\}/g, target.name)
        .replace(/\{\{nomor\}\}/g, target.chatId);

      setDispatchLog({
        sent,
        total: recipients.length,
        failed,
        statusText: `Mengirim ke ${target.name} (${i + 1}/${recipients.length})...`,
      });

      try {
        const cleanFileUrl = fileUrl.trim();
        const res = cleanFileUrl
          ? await fetch("/api/sendFile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chatId: target.chatId,
                url: cleanFileUrl,
                caption: renderedText || undefined,
                session: selectedSession,
              }),
            })
          : await fetch("/api/sendText", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chatId: target.chatId,
                text: renderedText,
                session: selectedSession,
              }),
            });

        if (res.ok) sent++;
        else failed++;
      } catch {
        failed++;
      }

      if (i < recipients.length - 1) {
        const waitMs = parseRandomDelayMs(delaySec);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }

    setDispatchLog({
      sent,
      total: recipients.length,
      failed,
      statusText: `Selesai: ${sent} terkirim${failed > 0 ? `, ${failed} gagal` : ""}.`,
    });
    setSending(false);
  };

  return (
    <PokoAppShell
      title="Broadcast WhatsApp (Blash)"
      subtitle="Kirim pesan massal ke Kontak atau Grup WhatsApp (@g.us) dengan proteksi anti-banned"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left 2 Cols: Campaign Setup Form */}
        <div className="lg:col-span-2 space-y-6">
          <div className="p-7 rounded-3xl bg-white border border-poko-border shadow-subtle space-y-5">
            <h3 className="font-bold text-sm text-poko-charcoal">Form Buat Kampanye Broadcast</h3>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Nama Kampanye
                  </label>
                  <input
                    type="text"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder="Contoh: Info Promo Grup Komunitas"
                    className="w-full px-4 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Kirim Melalui Nomor WhatsApp
                  </label>
                  <select
                    value={selectedSession}
                    onChange={(e) => {
                      setSelectedSession(e.target.value);
                      setActiveSessionName(e.target.value);
                    }}
                    className="w-full px-4 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                  >
                    {devices.length > 0 ? (
                      devices.map((d) => (
                        <option key={d.session} value={d.session}>
                          {d.label} ({d.phone})
                        </option>
                      ))
                    ) : (
                      <option value="default">Sesi Default</option>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Target Audiens / Tujuan
                  </label>
                  <select
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                  >
                    <option value="whatsapp-group">Grup WhatsApp (Pilih Grup Aktif)</option>
                    <option value="manual">Input Nomor / Group ID (@g.us) Manual</option>
                    <option value="vip">Pelanggan VIP (0 Kontak)</option>
                    <option value="leads">Semua Leads Masuk (0 Kontak)</option>
                    <option value="closed">Deal Won / Pelanggan Aktif (0 Kontak)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Random Jeda Waktu Pengiriman (Anti-Banned)
                  </label>
                  <select
                    value={delaySec}
                    onChange={(e) => setDelaySec(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                  >
                    <option value="8-15">Sangat Aman: 8 - 15 Detik (Direkomendasikan)</option>
                    <option value="5-10">Standar: 5 - 10 Detik</option>
                    <option value="15-30">Ekstra Santai: 15 - 30 Detik</option>
                  </select>
                </div>
              </div>

              {/* WhatsApp Group Selector */}
              {targetAudience === "whatsapp-group" && (
                <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600" />
                      <span className="text-xs font-bold text-poko-charcoal">
                        Daftar Grup WhatsApp ({selectedGroupIds.length}/{groups.length} dipilih)
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        disabled={filteredGroups.length === 0}
                        className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        Pilih Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedGroupIds([])}
                        disabled={selectedGroupIds.length === 0}
                        className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-[11px] font-semibold text-stone-600 hover:bg-stone-100 disabled:opacity-50"
                      >
                        Kosongkan
                      </button>
                      <button
                        type="button"
                        onClick={() => loadGroups(selectedSession, true)}
                        disabled={syncingGroups || loadingGroups}
                        className="flex items-center gap-1 px-3 py-1 rounded-lg bg-poko-charcoal text-white text-[11px] font-semibold hover:bg-black disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${syncingGroups ? "animate-spin" : ""}`}
                        />
                        {syncingGroups ? "Menyinkronkan..." : "Sync Daftar Grup"}
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={groupSearch}
                      onChange={(e) => setGroupSearch(e.target.value)}
                      placeholder="Cari nama grup atau ID (@g.us)..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                    />
                  </div>

                  {groupError && (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{groupError}</span>
                    </div>
                  )}

                  {loadingGroups ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-stone-500">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Memuat daftar grup WhatsApp...</span>
                    </div>
                  ) : filteredGroups.length === 0 ? (
                    <div className="py-5 text-center text-xs text-stone-500">
                      Belum ada grup terbaca. Klik <strong>Sync Daftar Grup</strong> untuk mengambil daftar grup terbaru dari WhatsApp Anda.
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                      {filteredGroups.map((g) => {
                        const checked = selectedGroupIds.includes(g.id);
                        return (
                          <label
                            key={g.id}
                            className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                              checked
                                ? "bg-emerald-50/70 border-emerald-300"
                                : "bg-white border-stone-200 hover:bg-stone-50"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleGroup(g.id)}
                                className="rounded border-stone-300 text-poko-charcoal focus:ring-poko-charcoal"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-poko-charcoal truncate">
                                  {g.name}
                                </div>
                                <div className="text-[10px] text-stone-400 font-mono truncate">
                                  {g.id}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 px-2 py-0.5 rounded-full bg-stone-100 text-[10px] font-medium text-stone-600">
                              {g.participantsCount ?? 0} anggota
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {groupsUpdatedAt && (
                    <div className="text-[10px] text-stone-400">
                      Terakhir sinkronisasi:{" "}
                      {new Date(groupsUpdatedAt).toLocaleString("id-ID")}
                    </div>
                  )}
                </div>
              )}

              {targetAudience === "manual" && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Daftar Nomor / Group ID (pisahkan dengan baris baru atau koma)
                  </label>
                  <textarea
                    rows={3}
                    value={manualTargets}
                    onChange={(e) => setManualTargets(e.target.value)}
                    placeholder={"6281234567890\n120363xxxxxxxxx@g.us"}
                    className="w-full p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-mono text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-stone-700">
                    Template Pesan WhatsApp
                  </label>
                  <div className="flex items-center gap-1.5 text-[11px] text-stone-400">
                    <span>Variabel:</span>
                    <button
                      type="button"
                      onClick={() => setMessageTemplate((prev) => prev + " {{nama}}")}
                      className="px-1.5 py-0.5 rounded bg-stone-100 hover:bg-stone-200 text-stone-700 font-mono"
                    >
                      {"{{nama}}"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMessageTemplate((prev) => prev + " {{nomor}}")}
                      className="px-1.5 py-0.5 rounded bg-stone-100 hover:bg-stone-200 text-stone-700 font-mono"
                    >
                      {"{{nomor}}"}
                    </button>
                  </div>
                </div>

                <textarea
                  rows={5}
                  value={messageTemplate}
                  onChange={(e) => setMessageTemplate(e.target.value)}
                  placeholder="Halo {{nama}}! Tulis isi pesan broadcast Anda di sini..."
                  className="w-full p-4 rounded-2xl bg-stone-50 border border-stone-200 text-xs text-stone-800 font-sans leading-relaxed focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                />
              </div>

              {showAttachment && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    URL Gambar / File PDF (Publik HTTPS)
                  </label>
                  <input
                    type="url"
                    value={fileUrl}
                    onChange={(e) => setFileUrl(e.target.value)}
                    placeholder="https://example.com/promo-atau-brosur.pdf"
                    className="w-full px-4 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-poko-charcoal/20"
                  />
                </div>
              )}

              {dispatchLog && (
                <div className="flex items-center justify-between p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-700">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{dispatchLog.statusText}</span>
                  </div>
                  {dispatchLog.total > 0 && (
                    <span className="font-mono text-[11px] font-semibold">
                      {dispatchLog.sent}/{dispatchLog.total}
                    </span>
                  )}
                </div>
              )}

              {/* Action buttons */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setShowAttachment((v) => !v)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                    showAttachment
                      ? "bg-stone-100 border-stone-300 text-poko-charcoal"
                      : "border-stone-200 text-stone-600 hover:bg-stone-50"
                  }`}
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  Lampirkan Gambar / Brosur PDF
                </button>

                <button
                  type="button"
                  disabled={sending}
                  onClick={handleSendBroadcast}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-poko-charcoal text-white text-xs font-semibold hover:bg-black transition-all shadow-sm disabled:opacity-60"
                >
                  {sending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  {sending ? "Mengirim Broadcast..." : "Mulai Kirim Broadcast Sekarang"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right 1 Col: Phone Preview & Safety Advice */}
        <div className="space-y-6">
          <div className="p-6 rounded-3xl bg-[#f0f2f5] border border-stone-300/80 shadow-subtle space-y-4">
            <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wider block">
              Live Preview di Layar Penerima
            </span>

            <div className="p-4 rounded-2xl bg-white shadow-xs border border-stone-200/70 text-xs text-poko-charcoal leading-relaxed whitespace-pre-wrap">
              {fileUrl.trim() && (
                <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-stone-100 text-[11px] text-stone-600 font-mono truncate">
                  Lampiran: {fileUrl.trim()}
                </div>
              )}
              {messageTemplate
                ? messageTemplate.replace(/\{\{nama\}\}/g, "Nama Grup / Penerima")
                : "Ketik template pesan di kolom kiri untuk melihat live preview WhatsApp..."}
              <div className="mt-2 text-right text-[10px] text-stone-400">13:45 ✓✓</div>
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-poko-linen border border-stone-300/60 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-poko-charcoal">
              <ShieldAlert className="w-4 h-4 text-emerald-600" />
              Proteksi Anti-Banned & Cache Grup
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">
              Daftar grup disimpan dalam cache per sesi agar tidak memanggil query grup ke WhatsApp secara berulang. Gunakan tombol <strong>Sync Daftar Grup</strong> hanya saat baru bergabung ke grup baru.
            </p>
          </div>
        </div>
      </div>
    </PokoAppShell>
  );
}
