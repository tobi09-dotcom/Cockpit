"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CSC_MEAS,
  CSC_SVC,
  FTMS_CTRL,
  FTMS_DATA,
  FTMS_SVC,
  HR_MEAS,
  HR_SVC,
  buildTargetPowerCommand,
  parseCscData,
  parseFtmsData,
  parseHrData,
  sleep,
} from "@/lib/bluetooth";
import { fmtClock, fmtDuration } from "@/lib/format";
import { createRide, fetchRides } from "@/lib/rides-client";
import type { Ride, RideSample, SensorStatus } from "@/lib/types";
import { useToast } from "./ToastProvider";

export function CockpitApp() {
  const router = useRouter();
  const { showToast } = useToast();

  // Live metrics
  const [liveWatt, setLiveWatt] = useState(0);
  const [liveHr, setLiveHr] = useState(0);
  const [liveRpm, setLiveRpm] = useState(0);
  const [targetWatt, setTargetWatt] = useState(150);
  const [stepSize, setStepSize] = useState<5 | 10>(5);

  // Recording state
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [avgWatt, setAvgWatt] = useState(0);
  const [maxWatt, setMaxWatt] = useState(0);
  const [avgHr, setAvgHr] = useState<number | null>(null);
  const [avgRpm, setAvgRpm] = useState<number | null>(null);

  // Clock & saved count
  const [clock, setClock] = useState("--:--");
  const [rideCount, setRideCount] = useState(0);

  // Sensor statuses
  const [d100Status, setD100Status] = useState<SensorStatus>("disconnected");
  const [hrStatus, setHrStatus] = useState<SensorStatus>("disconnected");
  const [cscStatus, setCscStatus] = useState<SensorStatus>("disconnected");
  const [demo, setDemo] = useState(false);

  // Mutable refs for 1 Hz timer & BLE handlers
  const stateRef = useRef({
    liveWatt: 0,
    liveHr: 0,
    liveRpm: 0,
    targetWatt: 150,
    isRunning: false,
    isPaused: false,
    elapsedSec: 0,
    rideStartIso: null as string | null,
    samples: [] as RideSample[],
    sumW: 0,
    countW: 0,
    maxW: 0,
    sumHr: 0,
    countHr: 0,
    sumRpm: 0,
    countRpm: 0,
    demo: false,
    demoHrFloat: 112,
    demoRpmFloat: 88,
    d100Connected: false,
    hrConnected: false,
    cscConnected: false,
  });

  const bleRef = useRef<{
    d100Device: BluetoothDevice | null;
    d100Ctrl: BluetoothRemoteGATTCharacteristic | null;
    writeQueue: Promise<void>;
    debounceTimer: number | null;
    hrDevice: BluetoothDevice | null;
    cscDevice: BluetoothDevice | null;
    cscPrev: { prevRevs: number | null; prevTime: number | null };
    cscLastCrankMs: number;
    wakeLock: WakeLockSentinel | null;
  }>({
    d100Device: null,
    d100Ctrl: null,
    writeQueue: Promise.resolve(),
    debounceTimer: null,
    hrDevice: null,
    cscDevice: null,
    cscPrev: { prevRevs: null, prevTime: null },
    cscLastCrankMs: 0,
    wakeLock: null,
  });

  const enqueueFtmsWrite = useCallback((bytes: Uint8Array<ArrayBuffer>) => {
    const ctrl = bleRef.current.d100Ctrl;
    if (!ctrl || !stateRef.current.d100Connected) return Promise.resolve();
    bleRef.current.writeQueue = bleRef.current.writeQueue
      .then(() => ctrl.writeValue(bytes))
      .catch((err) => console.warn("FTMS write error:", err));
    return bleRef.current.writeQueue;
  }, []);

  const sendTargetPowerDebounced = useCallback(
    (watts: number) => {
      if (!stateRef.current.d100Connected || !bleRef.current.d100Ctrl) return;
      if (bleRef.current.debounceTimer !== null) {
        window.clearTimeout(bleRef.current.debounceTimer);
      }
      bleRef.current.debounceTimer = window.setTimeout(() => {
        void enqueueFtmsWrite(buildTargetPowerCommand(watts));
      }, 100);
    },
    [enqueueFtmsWrite]
  );

  const requestWakeLock = useCallback(async () => {
    try {
      if ("wakeLock" in navigator && !bleRef.current.wakeLock) {
        const sentinel = await navigator.wakeLock.request("screen");
        bleRef.current.wakeLock = sentinel;
        sentinel.addEventListener("release", () => {
          bleRef.current.wakeLock = null;
        });
      }
    } catch {
      // Ignore unsupported environments
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (bleRef.current.wakeLock) {
        await bleRef.current.wakeLock.release();
        bleRef.current.wakeLock = null;
      }
    } catch {
      // Ignore
    }
  }, []);

  // Load saved rides count & start 1 Hz engine
  useEffect(() => {
    void fetchRides().then(({ rides }) => setRideCount(rides.length));
    setClock(fmtClock(new Date()));

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        stateRef.current.isRunning &&
        !stateRef.current.isPaused
      ) {
        void requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const timer = window.setInterval(() => {
      const s = stateRef.current;
      setClock(fmtClock(new Date()));

      // Cadence watchdog (3.5 s)
      if (s.cscConnected && !s.demo && bleRef.current.cscLastCrankMs > 0) {
        if (Date.now() - bleRef.current.cscLastCrankMs > 3500 && s.liveRpm !== 0) {
          s.liveRpm = 0;
          setLiveRpm(0);
        }
      }

      // Demo simulation
      if (s.demo) {
        const jitterW = Math.round((Math.random() - 0.5) * 8);
        s.liveWatt = Math.max(0, s.targetWatt + jitterW);

        const targetHr = Math.min(188, 92 + s.targetWatt * 0.34);
        s.demoHrFloat += (targetHr - s.demoHrFloat) * 0.05 + (Math.random() - 0.5) * 1.2;
        s.liveHr = Math.round(Math.max(60, Math.min(195, s.demoHrFloat)));

        s.demoRpmFloat += (88.5 - s.demoRpmFloat) * 0.15 + (Math.random() - 0.5) * 2.2;
        s.liveRpm = Math.round(Math.max(78, Math.min(98, s.demoRpmFloat)));

        setLiveWatt(s.liveWatt);
        setLiveHr(s.liveHr);
        setLiveRpm(s.liveRpm);
      }

      // 1 Hz workout recording
      if (s.isRunning && !s.isPaused) {
        s.elapsedSec += 1;
        s.samples.push([s.elapsedSec, s.liveWatt, s.liveHr, s.liveRpm, s.targetWatt]);
        s.sumW += s.liveWatt;
        s.countW += 1;
        if (s.liveWatt > s.maxW) s.maxW = s.liveWatt;
        if (s.liveHr > 0) {
          s.sumHr += s.liveHr;
          s.countHr += 1;
        }
        if (s.liveRpm > 0) {
          s.sumRpm += s.liveRpm;
          s.countRpm += 1;
        }

        setElapsedSec(s.elapsedSec);
        setAvgWatt(s.countW > 0 ? Math.round(s.sumW / s.countW) : 0);
        setMaxWatt(s.maxW);
        setAvgHr(s.countHr > 0 ? Math.round(s.sumHr / s.countHr) : null);
        setAvgRpm(s.countRpm > 0 ? Math.round(s.sumRpm / s.countRpm) : null);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [requestWakeLock]);

  // BLE: Van Rysel D100 (FTMS 0x1826)
  const toggleD100 = async () => {
    if (stateRef.current.d100Connected && bleRef.current.d100Device) {
      try {
        bleRef.current.d100Device.gatt?.disconnect();
      } catch {
        // ignore
      }
      return;
    }
    if (typeof navigator === "undefined" || !navigator.bluetooth) {
      showToast("Web Bluetooth nicht verfügbar (Chrome/Edge oder Bluefy nutzen)", "err");
      return;
    }
    try {
      setD100Status("connecting");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [FTMS_SVC] }],
      });
      bleRef.current.d100Device = device;
      device.addEventListener("gattserverdisconnected", () => {
        stateRef.current.d100Connected = false;
        bleRef.current.d100Ctrl = null;
        stateRef.current.liveWatt = 0;
        setLiveWatt(0);
        setD100Status("disconnected");
        showToast("D100 getrennt");
      });

      const server = await device.gatt?.connect();
      if (!server) throw new Error("Keine GATT-Verbindung");
      const service = await server.getPrimaryService(FTMS_SVC);

      const dataChar = await service.getCharacteristic(FTMS_DATA);
      await dataChar.startNotifications();
      dataChar.addEventListener("characteristicvaluechanged", (ev) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic;
        if (!target.value) return;
        const parsed = parseFtmsData(target.value);
        if (parsed.cadence !== undefined && !stateRef.current.cscConnected && !stateRef.current.demo) {
          stateRef.current.liveRpm = parsed.cadence;
          setLiveRpm(parsed.cadence);
        }
        if (parsed.power !== undefined && !stateRef.current.demo) {
          stateRef.current.liveWatt = parsed.power;
          setLiveWatt(parsed.power);
        }
      });

      try {
        const ctrlChar = await service.getCharacteristic(FTMS_CTRL);
        bleRef.current.d100Ctrl = ctrlChar;
        try {
          await ctrlChar.startNotifications();
        } catch {
          // optional
        }
        stateRef.current.d100Connected = true;
        await enqueueFtmsWrite(new Uint8Array([0x00])); // Request Control
        await sleep(150);
        await enqueueFtmsWrite(new Uint8Array([0x07])); // Start / Resume
        await sleep(150);
        await enqueueFtmsWrite(buildTargetPowerCommand(stateRef.current.targetWatt));
      } catch {
        stateRef.current.d100Connected = true;
      }

      setD100Status("connected");
      showToast("D100 verbunden", "ok");
    } catch (err) {
      setD100Status("disconnected");
      const e = err as Error;
      if (e && e.name !== "NotFoundError") {
        showToast(`D100 Fehler: ${e.message}`, "err");
      }
    }
  };

  // BLE: Heart Rate (0x180D)
  const toggleHr = async () => {
    if (stateRef.current.hrConnected && bleRef.current.hrDevice) {
      try {
        bleRef.current.hrDevice.gatt?.disconnect();
      } catch {
        // ignore
      }
      return;
    }
    if (typeof navigator === "undefined" || !navigator.bluetooth) {
      showToast("Web Bluetooth nicht verfügbar (Chrome/Edge oder Bluefy nutzen)", "err");
      return;
    }
    try {
      setHrStatus("connecting");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [HR_SVC] }],
      });
      bleRef.current.hrDevice = device;
      device.addEventListener("gattserverdisconnected", () => {
        stateRef.current.hrConnected = false;
        stateRef.current.liveHr = 0;
        setLiveHr(0);
        setHrStatus("disconnected");
        showToast("Puls getrennt");
      });

      const server = await device.gatt?.connect();
      if (!server) throw new Error("Keine GATT-Verbindung");
      const service = await server.getPrimaryService(HR_SVC);
      const char = await service.getCharacteristic(HR_MEAS);
      await char.startNotifications();
      char.addEventListener("characteristicvaluechanged", (ev) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic;
        if (!target.value || stateRef.current.demo) return;
        const bpm = parseHrData(target.value);
        if (bpm !== null) {
          stateRef.current.liveHr = bpm;
          setLiveHr(bpm);
        }
      });

      stateRef.current.hrConnected = true;
      setHrStatus("connected");
      showToast("Puls verbunden", "ok");
    } catch (err) {
      setHrStatus("disconnected");
      const e = err as Error;
      if (e && e.name !== "NotFoundError") {
        showToast(`Puls Fehler: ${e.message}`, "err");
      }
    }
  };

  // BLE: Cadence Sensor (CSC 0x1816)
  const toggleCsc = async () => {
    if (stateRef.current.cscConnected && bleRef.current.cscDevice) {
      try {
        bleRef.current.cscDevice.gatt?.disconnect();
      } catch {
        // ignore
      }
      return;
    }
    if (typeof navigator === "undefined" || !navigator.bluetooth) {
      showToast("Web Bluetooth nicht verfügbar (Chrome/Edge oder Bluefy nutzen)", "err");
      return;
    }
    try {
      setCscStatus("connecting");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [CSC_SVC] }],
      });
      bleRef.current.cscDevice = device;
      bleRef.current.cscPrev = { prevRevs: null, prevTime: null };
      bleRef.current.cscLastCrankMs = 0;

      device.addEventListener("gattserverdisconnected", () => {
        stateRef.current.cscConnected = false;
        bleRef.current.cscPrev = { prevRevs: null, prevTime: null };
        stateRef.current.liveRpm = 0;
        setLiveRpm(0);
        setCscStatus("disconnected");
        showToast("RPM-Sensor getrennt");
      });

      const server = await device.gatt?.connect();
      if (!server) throw new Error("Keine GATT-Verbindung");
      const service = await server.getPrimaryService(CSC_SVC);
      const char = await service.getCharacteristic(CSC_MEAS);
      await char.startNotifications();
      char.addEventListener("characteristicvaluechanged", (ev) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic;
        if (!target.value || stateRef.current.demo) return;
        const { rpm, next } = parseCscData(target.value, bleRef.current.cscPrev);
        bleRef.current.cscPrev = next;
        if (rpm !== null) {
          stateRef.current.liveRpm = rpm;
          bleRef.current.cscLastCrankMs = Date.now();
          setLiveRpm(rpm);
        }
      });

      stateRef.current.cscConnected = true;
      setCscStatus("connected");
      showToast("RPM-Sensor verbunden", "ok");
    } catch (err) {
      setCscStatus("disconnected");
      const e = err as Error;
      if (e && e.name !== "NotFoundError") {
        showToast(`RPM Fehler: ${e.message}`, "err");
      }
    }
  };

  const changeTargetWatt = (dir: -1 | 1) => {
    const next = Math.max(30, Math.min(600, stateRef.current.targetWatt + dir * stepSize));
    stateRef.current.targetWatt = next;
    setTargetWatt(next);
    sendTargetPowerDebounced(next);
  };

  const toggleDemo = () => {
    const next = !stateRef.current.demo;
    stateRef.current.demo = next;
    setDemo(next);
    if (!next) {
      if (!stateRef.current.d100Connected) {
        stateRef.current.liveWatt = 0;
        setLiveWatt(0);
      }
      if (!stateRef.current.hrConnected) {
        stateRef.current.liveHr = 0;
        setLiveHr(0);
      }
      if (!stateRef.current.cscConnected) {
        stateRef.current.liveRpm = 0;
        setLiveRpm(0);
      }
      showToast("Demo beendet");
    } else {
      stateRef.current.demoHrFloat = 112;
      stateRef.current.demoRpmFloat = 88;
      showToast("Demo aktiv", "ok");
    }
  };

  const toggleStartPause = () => {
    const s = stateRef.current;
    if (!s.isRunning) {
      s.isRunning = true;
      s.isPaused = false;
      s.elapsedSec = 0;
      s.rideStartIso = new Date().toISOString();
      s.samples = [];
      s.sumW = 0;
      s.countW = 0;
      s.maxW = 0;
      s.sumHr = 0;
      s.countHr = 0;
      s.sumRpm = 0;
      s.countRpm = 0;

      setIsRunning(true);
      setIsPaused(false);
      setElapsedSec(0);
      setAvgWatt(0);
      setMaxWatt(0);
      setAvgHr(null);
      setAvgRpm(null);
      void requestWakeLock();
      showToast("Aufzeichnung gestartet", "ok");
    } else if (!s.isPaused) {
      s.isPaused = true;
      setIsPaused(true);
      showToast("Pausiert");
    } else {
      s.isPaused = false;
      setIsPaused(false);
      void requestWakeLock();
      showToast("Fortgesetzt", "ok");
    }
  };

  const stopAndSaveRide = async () => {
    const s = stateRef.current;
    if (!s.isRunning) return;
    s.isRunning = false;
    s.isPaused = false;
    setIsRunning(false);
    setIsPaused(false);
    void releaseWakeLock();

    if (s.samples.length === 0) {
      showToast("Keine Daten zum Speichern");
      return;
    }

    const startIso = s.rideStartIso || new Date().toISOString();
    const d = new Date(startIso);
    const defaultName =
      "D100 Training " +
      d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) +
      " " +
      d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

    const newRide: Ride = {
      id: "ride_" + Date.now(),
      name: defaultName,
      dateIso: startIso,
      durationSec: s.elapsedSec,
      samples: s.samples.slice(),
    };

    const source = await createRide(newRide);
    const { rides: latest } = await fetchRides();
    setRideCount(latest.length);

    s.elapsedSec = 0;
    s.samples = [];
    s.sumW = 0;
    s.countW = 0;
    s.maxW = 0;
    s.sumHr = 0;
    s.countHr = 0;
    s.sumRpm = 0;
    s.countRpm = 0;

    setElapsedSec(0);
    setAvgWatt(0);
    setMaxWatt(0);
    setAvgHr(null);
    setAvgRpm(null);

    showToast(
      source === "cloud" ? "In Cloud gespeichert" : "Lokal gespeichert",
      "ok"
    );
    router.push(`/analysis?ride=${encodeURIComponent(newRide.id)}`);
  };

  const sensorClass = (status: SensorStatus) =>
    status === "connected"
      ? "sensor-btn connected"
      : status === "connecting"
        ? "sensor-btn connecting"
        : "sensor-btn";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-group">
          <button type="button" className={sensorClass(d100Status)} onClick={toggleD100}>
            <span className="led" />
            D100
          </button>
          <button type="button" className={sensorClass(hrStatus)} onClick={toggleHr}>
            <span className="led" />
            Puls
          </button>
          <button type="button" className={sensorClass(cscStatus)} onClick={toggleCsc}>
            <span className="led" />
            RPM
          </button>
        </div>

        <div className="time-cluster tabular">
          <div className="time-item">
            <span className="time-lbl">Uhr</span>
            <span className="time-val">{clock}</span>
          </div>
          <span className="time-sep" />
          <div className="time-item">
            <span className="time-lbl">Zeit</span>
            <span className={`time-val${isRunning && !isPaused ? " recording" : ""}`}>
              {fmtDuration(elapsedSec)}
            </span>
          </div>
        </div>

        <div className="topbar-group">
          <button
            type="button"
            className={`pill-btn${!isRunning || isPaused ? " primary" : " paused"}`}
            onClick={toggleStartPause}
          >
            {!isRunning ? "Start" : isPaused ? "Weiter" : "Pause"}
          </button>
          <button
            type="button"
            className="pill-btn danger"
            disabled={!isRunning}
            onClick={stopAndSaveRide}
          >
            Stop &amp; Save
          </button>
          <button
            type="button"
            className={`pill-btn${demo ? " demo-on" : ""}`}
            onClick={toggleDemo}
          >
            Demo
          </button>
          <Link href="/analysis" className="pill-btn">
            Analyse <span className="count-badge tabular">{rideCount}</span>
          </Link>
        </div>
      </header>

      <main className="cockpit-main">
        <section className="cockpit-top">
          <div className="metric-panel hero">
            <div className="metric-head">
              <span className="metric-label">Leistung</span>
              <span className="metric-sub tabular">
                Ziel <strong>{targetWatt} W</strong> · Max <strong>{maxWatt} W</strong>
              </span>
            </div>
            <div className="metric-value-wrap">
              <span className="metric-value watt-hero tabular">{liveWatt}</span>
              <span className="metric-unit">W</span>
            </div>
          </div>

          <div className="metric-panel">
            <div className="metric-head">
              <span className="metric-label">ERG Zielwert</span>
              <div className="step-switch" role="group" aria-label="Schrittweite">
                <button
                  type="button"
                  className={`step-btn${stepSize === 5 ? " active" : ""}`}
                  onClick={() => setStepSize(5)}
                >
                  5 W
                </button>
                <button
                  type="button"
                  className={`step-btn${stepSize === 10 ? " active" : ""}`}
                  onClick={() => setStepSize(10)}
                >
                  10 W
                </button>
              </div>
            </div>
            <div className="erg-controls">
              <div className="erg-readout-row">
                <button
                  type="button"
                  className="erg-btn"
                  aria-label="Zielwert verringern"
                  onClick={() => changeTargetWatt(-1)}
                >
                  −
                </button>
                <div className="erg-target-wrap">
                  <span className="erg-target-val tabular">{targetWatt}</span>
                  <span className="metric-unit">W</span>
                </div>
                <button
                  type="button"
                  className="erg-btn"
                  aria-label="Zielwert erhöhen"
                  onClick={() => changeTargetWatt(1)}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="cockpit-bottom">
          <div className="metric-panel">
            <div className="metric-head">
              <span className="metric-label">Ø Leistung</span>
              <span className="metric-sub">Session</span>
            </div>
            <div className="metric-value-wrap">
              <span className="metric-value secondary tabular">{avgWatt}</span>
              <span className="metric-unit">W</span>
            </div>
          </div>

          <div className="metric-panel">
            <div className="metric-head">
              <span className="metric-label">Herzfrequenz</span>
              <span className="metric-sub tabular">
                Ø <strong>{avgHr ?? "--"}</strong>
              </span>
            </div>
            <div className="metric-value-wrap">
              <span className="metric-value secondary hr tabular">
                {liveHr > 0 ? liveHr : "--"}
              </span>
              <span className="metric-unit">BPM</span>
            </div>
          </div>

          <div className="metric-panel">
            <div className="metric-head">
              <span className="metric-label">Trittfrequenz</span>
              <span className="metric-sub tabular">
                Ø <strong>{avgRpm ?? "--"}</strong>
              </span>
            </div>
            <div className="metric-value-wrap">
              <span className="metric-value secondary rpm tabular">{liveRpm}</span>
              <span className="metric-unit">RPM</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
