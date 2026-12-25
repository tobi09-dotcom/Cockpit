"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import {
  copyTextSafe,
  fmtDateShort,
  fmtDuration,
  safeFilename,
  triggerBlobDownload,
} from "@/lib/format";
import { computeMinuteBuckets, computeRideStats } from "@/lib/rides";
import {
  createRide,
  deleteRideApi,
  fetchRides,
  renameRideApi,
} from "@/lib/rides-client";
import { buildTcxXml, parseTcxXml } from "@/lib/tcx";
import type { ChartResolution, ChartSeriesVisibility, Ride } from "@/lib/types";
import { RideChart } from "./RideChart";
import { useToast } from "./ToastProvider";

export function AnalysisApp() {
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const [rides, setRides] = useState<Ride[]>([]);
  const [storageSource, setStorageSource] = useState<"cloud" | "local" | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState<ChartResolution>("minute");
  const [series, setSeries] = useState<ChartSeriesVisibility>({
    w: true,
    hr: true,
    rpm: true,
    target: true,
  });
  const [selectedMinute, setSelectedMinute] = useState<number | null>(null);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);

  // Modals
  const [tcxModalOpen, setTcxModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState("");

  useEffect(() => {
    let active = true;
    void fetchRides().then(({ rides: loaded, source }) => {
      if (!active) return;
      setRides(loaded);
      setStorageSource(source);
      const fromQuery = searchParams.get("ride");
      if (fromQuery && loaded.some((r) => r.id === fromQuery)) {
        setSelectedId(fromQuery);
      } else if (loaded.length > 0) {
        setSelectedId(loaded[0].id);
      }
    });
    return () => {
      active = false;
    };
  }, [searchParams]);

  const selectedRide = useMemo(() => {
    if (!rides.length) return null;
    return rides.find((r) => r.id === selectedId) || rides[0];
  }, [rides, selectedId]);

  const stats = useMemo(
    () => (selectedRide ? computeRideStats(selectedRide) : null),
    [selectedRide]
  );

  const buckets = useMemo(
    () => (selectedRide ? computeMinuteBuckets(selectedRide) : []),
    [selectedRide]
  );

  const tcxXml = useMemo(
    () => (tcxModalOpen && selectedRide ? buildTcxXml(selectedRide) : ""),
    [tcxModalOpen, selectedRide]
  );

  const selectRide = (id: string) => {
    setSelectedId(id);
    setSelectedMinute(null);
    setScrubIdx(null);
  };

  const deleteRide = async (id: string) => {
    const updated = rides.filter((r) => r.id !== id);
    setRides(updated);
    if (selectedId === id) {
      setSelectedId(updated[0]?.id ?? null);
    }
    const source = await deleteRideApi(id);
    setStorageSource(source);
    showToast(source === "cloud" ? "Aus Cloud gelöscht" : "Fahrt gelöscht");
  };

  const renameRide = async (newName: string) => {
    if (!selectedRide) return;
    const trimmed = newName.trim() || "D100 Training";
    const updated = rides.map((r) =>
      r.id === selectedRide.id ? { ...r, name: trimmed } : r
    );
    setRides(updated);
    const source = await renameRideApi(selectedRide.id, trimmed);
    setStorageSource(source);
  };

  const toggleSeries = (key: keyof ChartSeriesVisibility) => {
    setSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const downloadTcx = () => {
    if (!selectedRide) return;
    const xml = buildTcxXml(selectedRide);
    triggerBlobDownload(
      xml,
      safeFilename(selectedRide.name, "tcx"),
      "application/vnd.garmin.tcx+xml"
    );
    showToast("TCX heruntergeladen", "ok");
  };

  const copyTcx = () => {
    if (copyTextSafe(tcxXml)) showToast("TCX in Zwischenablage kopiert", "ok");
    else showToast("Kopieren fehlgeschlagen", "err");
  };

  const copyChatMinutes = () => {
    if (!selectedRide || !stats) return;
    const rows = [
      `${selectedRide.name} (${fmtDateShort(selectedRide.dateIso)})`,
      `Dauer: ${fmtDuration(stats.dur)} | Ø ${stats.avgW}W (Max ${stats.maxW}W) | Ø ${stats.avgHr || "--"} BPM | Ø ${stats.avgRpm || "--"} RPM | ${stats.kj} kJ`,
      "Min | Ø Watt | Max W | Ø Puls | Ø RPM",
      ...buckets.map(
        (b) =>
          `${String(b.min).padStart(2, "0")}  | ${String(b.avgW).padStart(5, " ")}W | ${String(b.maxW).padStart(4, " ")}W | ${String(b.avgHr || "--").padStart(6, " ")} | ${String(b.avgRpm || "--").padStart(5, " ")}`
      ),
    ];
    if (copyTextSafe(rows.join("\n"))) showToast("Minuten-Tabelle kopiert", "ok");
    else showToast("Kopieren fehlgeschlagen", "err");
  };

  const downloadJson = () => {
    if (!selectedRide) return;
    triggerBlobDownload(
      JSON.stringify(selectedRide, null, 2),
      safeFilename(selectedRide.name, "json"),
      "application/json"
    );
    showToast("JSON Backup gespeichert", "ok");
  };

  const handleImportFile = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result || ""));
    reader.readAsText(file);
  };

  const handleImportSubmit = async () => {
    const raw = importText.trim();
    if (!raw) {
      showToast("Bitte Datei wählen oder Text einfügen", "err");
      return;
    }
    try {
      let ride: Ride;
      if (raw.startsWith("{")) {
        const obj = JSON.parse(raw) as Partial<Ride>;
        if (!Array.isArray(obj.samples)) throw new Error("Ungültiges JSON-Format");
        ride = {
          id: "imp_" + Date.now(),
          name: obj.name || "Import JSON",
          dateIso: obj.dateIso || new Date().toISOString(),
          durationSec: obj.durationSec || obj.samples.length,
          samples: obj.samples,
        };
      } else {
        ride = parseTcxXml(raw);
      }
      const updated = [ride, ...rides];
      setRides(updated);
      selectRide(ride.id);
      setImportModalOpen(false);
      setImportText("");
      const source = await createRide(ride);
      setStorageSource(source);
      showToast(
        source === "cloud" ? "In Cloud importiert" : "Training importiert",
        "ok"
      );
    } catch (e) {
      showToast(`Import-Fehler: ${(e as Error).message}`, "err");
    }
  };

  const onMinuteRowClick = (min: number, idx: number) => {
    setSelectedMinute(min);
    if (resolution === "minute") {
      setScrubIdx(idx);
    } else if (selectedRide) {
      const targetSec = (min - 1) * 60 + 30;
      const sIdx = selectedRide.samples.findIndex((s) => s[0] >= targetSec);
      setScrubIdx(sIdx >= 0 ? sIdx : selectedRide.samples.length - 1);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-group">
          <Link href="/" className="pill-btn">
            ← Cockpit
          </Link>
          <span className="metric-label" style={{ marginLeft: 4 }}>
            Analyse
          </span>
        </div>

        <div className="topbar-group">
          <button
            type="button"
            className="pill-btn"
            onClick={() => {
              setImportText("");
              setImportModalOpen(true);
            }}
          >
            Import (TCX/JSON)
          </button>
        </div>
      </header>

      <div className="analysis-body">
        <aside className="ride-sidebar">
          <div className="sidebar-head">
            <span>Fahrten</span>
            <span className="tabular" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              {storageSource && (
                <span
                  title={
                    storageSource === "cloud"
                      ? "Mit Postgres-Datenbank synchronisiert"
                      : "Nur lokal in diesem Browser gespeichert"
                  }
                  style={{
                    fontSize: 9,
                    padding: "1px 5px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    color: storageSource === "cloud" ? "var(--green)" : "var(--dim)",
                  }}
                >
                  {storageSource === "cloud" ? "CLOUD" : "LOKAL"}
                </span>
              )}
              {rides.length}
            </span>
          </div>
          <div className="ride-list">
            {rides.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--dim)", padding: 8 }}>
                Keine Fahrten gespeichert.
              </div>
            ) : (
              rides.map((ride) => {
                const st = computeRideStats(ride);
                const active = selectedRide?.id === ride.id;
                return (
                  <div
                    key={ride.id}
                    className={`ride-item${active ? " active" : ""}`}
                    onClick={() => selectRide(ride.id)}
                  >
                    <div className="ride-item-top">
                      <span className="ride-name">{ride.name}</span>
                      <button
                        type="button"
                        className="icon-btn del"
                        title="Löschen"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteRide(ride.id);
                        }}
                      >
                        ×
                      </button>
                    </div>
                    <div className="ride-date tabular">
                      {fmtDateShort(ride.dateIso)} · {fmtDuration(st.dur)}
                    </div>
                    <div className="ride-stats tabular">
                      <span className="w">{st.avgW} W</span>
                      <span className="h">{st.avgHr ? `${st.avgHr} BPM` : "--"}</span>
                      <span className="r">{st.avgRpm ? `${st.avgRpm} RPM` : "--"}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <main className="analysis-detail">
          {!selectedRide || !stats ? (
            <div style={{ color: "var(--dim)", fontSize: 14, padding: 12 }}>
              Wähle eine Fahrt aus oder importiere eine TCX-/JSON-Datei.
            </div>
          ) : (
            <>
              <div className="detail-header">
                <div className="ride-title-wrap">
                  <input
                    key={selectedRide.id}
                    type="text"
                    className="ride-name-input"
                    defaultValue={selectedRide.name}
                    onBlur={(e) => renameRide(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                  />
                  <span className="ride-date tabular">
                    {fmtDateShort(selectedRide.dateIso)}
                  </span>
                </div>

                <div className="export-bar">
                  <button type="button" className="pill-btn" onClick={downloadTcx}>
                    TCX
                  </button>
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => setTcxModalOpen(true)}
                  >
                    TCX Text
                  </button>
                  <button type="button" className="pill-btn" onClick={copyChatMinutes}>
                    Minuten kopieren
                  </button>
                  <button type="button" className="pill-btn" onClick={downloadJson}>
                    JSON
                  </button>
                </div>
              </div>

              <div className="kpi-strip tabular">
                <div className="kpi-box">
                  <span className="kpi-lbl">Dauer</span>
                  <span className="kpi-val">{fmtDuration(stats.dur)}</span>
                </div>
                <div className="kpi-box">
                  <span className="kpi-lbl">Ø Watt</span>
                  <span className="kpi-val" style={{ color: "var(--amber)" }}>
                    {stats.avgW} W
                  </span>
                </div>
                <div className="kpi-box">
                  <span className="kpi-lbl">Max Watt</span>
                  <span className="kpi-val">{stats.maxW} W</span>
                </div>
                <div className="kpi-box">
                  <span className="kpi-lbl">Ø Puls</span>
                  <span className="kpi-val" style={{ color: "var(--rose)" }}>
                    {stats.avgHr ? `${stats.avgHr} BPM` : "--"}
                  </span>
                </div>
                <div className="kpi-box">
                  <span className="kpi-lbl">Max Puls</span>
                  <span className="kpi-val">
                    {stats.maxHr ? `${stats.maxHr} BPM` : "--"}
                  </span>
                </div>
                <div className="kpi-box">
                  <span className="kpi-lbl">Ø RPM</span>
                  <span className="kpi-val" style={{ color: "var(--cyan)" }}>
                    {stats.avgRpm ? `${stats.avgRpm} RPM` : "--"}
                  </span>
                </div>
                <div className="kpi-box">
                  <span className="kpi-lbl">Arbeit</span>
                  <span className="kpi-val">{stats.kj} kJ</span>
                </div>
              </div>

              <section className="chart-panel">
                <div className="chart-toolbar">
                  <div className="toggle-group">
                    <button
                      type="button"
                      className={`series-toggle${series.w ? " on" : ""}`}
                      onClick={() => toggleSeries("w")}
                    >
                      <span className="swatch" style={{ background: "var(--amber)" }} />
                      Watt
                    </button>
                    <button
                      type="button"
                      className={`series-toggle${series.target ? " on" : ""}`}
                      onClick={() => toggleSeries("target")}
                    >
                      <span className="swatch" style={{ background: "var(--dim)" }} />
                      Ziel
                    </button>
                    <button
                      type="button"
                      className={`series-toggle${series.hr ? " on" : ""}`}
                      onClick={() => toggleSeries("hr")}
                    >
                      <span className="swatch" style={{ background: "var(--rose)" }} />
                      Puls
                    </button>
                    <button
                      type="button"
                      className={`series-toggle${series.rpm ? " on" : ""}`}
                      onClick={() => toggleSeries("rpm")}
                    >
                      <span className="swatch" style={{ background: "var(--cyan)" }} />
                      RPM
                    </button>
                  </div>

                  <div className="step-switch" role="group" aria-label="Auflösung">
                    <button
                      type="button"
                      className={`step-btn${resolution === "minute" ? " active" : ""}`}
                      onClick={() => {
                        setResolution("minute");
                        setScrubIdx(null);
                      }}
                    >
                      Minuten
                    </button>
                    <button
                      type="button"
                      className={`step-btn${resolution === "second" ? " active" : ""}`}
                      onClick={() => {
                        setResolution("second");
                        setScrubIdx(null);
                      }}
                    >
                      Sekunden
                    </button>
                  </div>
                </div>

                <RideChart
                  ride={selectedRide}
                  resolution={resolution}
                  series={series}
                  selectedMinute={selectedMinute}
                  scrubIdx={scrubIdx}
                  onScrub={(idx, min) => {
                    setScrubIdx(idx);
                    setSelectedMinute(min);
                  }}
                />
              </section>

              <section className="table-panel">
                <table className="minute-table tabular">
                  <thead>
                    <tr>
                      <th>Minute</th>
                      <th>Ø Watt</th>
                      <th>Max Watt</th>
                      <th>Ø Puls</th>
                      <th>Ø RPM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {buckets.map((b, idx) => (
                      <tr
                        key={b.min}
                        className={selectedMinute === b.min ? "selected" : ""}
                        onClick={() => onMinuteRowClick(b.min, idx)}
                      >
                        <td>Min {b.min}</td>
                        <td style={{ color: "var(--amber)" }}>{b.avgW} W</td>
                        <td>{b.maxW} W</td>
                        <td style={{ color: "var(--rose)" }}>{b.avgHr || "--"}</td>
                        <td style={{ color: "var(--cyan)" }}>{b.avgRpm || "--"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </main>
      </div>

      {/* TCX Text Modal (iOS / Bluefy Fallback) */}
      {tcxModalOpen && selectedRide && (
        <div className="modal-backdrop" onClick={() => setTcxModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span className="modal-title">TCX XML Export</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setTcxModalOpen(false)}
              >
                ×
              </button>
            </div>
            <textarea className="modal-textarea" readOnly value={tcxXml} />
            <div className="modal-actions">
              <a
                className="pill-btn"
                href={`data:application/xml;charset=utf-8,${encodeURIComponent(tcxXml)}`}
                download={safeFilename(selectedRide.name, "tcx")}
              >
                Datei-Link
              </a>
              <button type="button" className="pill-btn primary" onClick={copyTcx}>
                Kopieren
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {importModalOpen && (
        <div className="modal-backdrop" onClick={() => setImportModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span className="modal-title">Training importieren (TCX / JSON)</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setImportModalOpen(false)}
              >
                ×
              </button>
            </div>
            <input
              type="file"
              accept=".tcx,.xml,.json"
              onChange={handleImportFile}
              style={{ fontSize: 12, color: "var(--muted)" }}
            />
            <textarea
              className="modal-textarea"
              placeholder="TCX XML oder JSON Backup hier einfügen…"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="pill-btn"
                onClick={() => setImportModalOpen(false)}
              >
                Abbrechen
              </button>
              <button
                type="button"
                className="pill-btn primary"
                onClick={handleImportSubmit}
              >
                Importieren
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
