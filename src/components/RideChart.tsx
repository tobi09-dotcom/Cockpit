"use client";

import { useEffect, useMemo, useRef } from "react";
import { fmtDuration } from "@/lib/format";
import { computeMinuteBuckets } from "@/lib/rides";
import type { ChartResolution, ChartSeriesVisibility, Ride } from "@/lib/types";

interface ChartPoint {
  label: string;
  min: number;
  w: number;
  maxW: number;
  hr: number;
  rpm: number;
  target: number;
}

interface RideChartProps {
  ride: Ride;
  resolution: ChartResolution;
  series: ChartSeriesVisibility;
  selectedMinute: number | null;
  scrubIdx: number | null;
  onScrub: (idx: number, minute: number) => void;
}

export function RideChart({
  ride,
  resolution,
  series,
  selectedMinute,
  scrubIdx,
  onScrub,
}: RideChartProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const metaRef = useRef({ padL: 42, plotW: 1 });

  const points: ChartPoint[] = useMemo(() => {
    if (resolution === "minute") {
      return computeMinuteBuckets(ride).map((b) => ({
        label: `Min ${b.min}`,
        min: b.min,
        w: b.avgW,
        maxW: b.maxW,
        hr: b.avgHr,
        rpm: b.avgRpm,
        target: b.avgTarget,
      }));
    }
    return (ride.samples || []).map((s) => ({
      label: fmtDuration(s[0]),
      min: Math.floor(Math.max(0, s[0] - 1) / 60) + 1,
      w: s[1] || 0,
      maxW: s[1] || 0,
      hr: s[2] || 0,
      rpm: s[3] || 0,
      target: s[4] || 0,
    }));
  }, [ride, resolution]);

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas || !wrap) return;

      const rect = wrap.getBoundingClientRect();
      const wCss = Math.max(200, Math.floor(rect.width));
      const hCss = Math.max(160, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;

      canvas.width = Math.floor(wCss * dpr);
      canvas.height = Math.floor(hCss * dpr);

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, wCss, hCss);

      if (points.length === 0) return;

      const padL = 44;
      const padR = 38;
      const padT = 14;
      const padB = 24;
      const plotW = wCss - padL - padR;
      const plotH = hCss - padT - padB;
      metaRef.current = { padL, plotW };

      let maxW = 100;
      let maxRight = 180;
      for (const p of points) {
        if (p.w > maxW) maxW = p.w;
        if (p.target > maxW) maxW = p.target;
        if (p.hr > maxRight) maxRight = p.hr;
        if (p.rpm > maxRight) maxRight = p.rpm;
      }
      maxW = Math.ceil((maxW * 1.12) / 50) * 50;
      maxRight = Math.ceil((maxRight * 1.08) / 20) * 20;

      const xAt = (i: number) =>
        points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
      const yW = (v: number) => padT + plotH - (v / maxW) * plotH;
      const yR = (v: number) => padT + plotH - (v / maxRight) * plotH;

      // Horizontal grid & axes
      ctx.lineWidth = 1;
      ctx.font = `600 10px ${getComputedStyle(document.body).fontFamily}`;
      for (let g = 0; g <= 4; g++) {
        const frac = g / 4;
        const y = padT + plotH * (1 - frac);
        ctx.strokeStyle = "#1f1f25";
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = "#a1a1aa";
        ctx.textAlign = "right";
        ctx.fillText(`${Math.round(maxW * frac)}W`, padL - 6, y + 3);

        ctx.fillStyle = "#71717a";
        ctx.textAlign = "left";
        ctx.fillText(String(Math.round(maxRight * frac)), padL + plotW + 6, y + 3);
      }

      // X labels
      ctx.fillStyle = "#71717a";
      ctx.textAlign = "center";
      const maxLabels = Math.max(4, Math.floor(plotW / 60));
      const step = Math.max(1, Math.ceil(points.length / maxLabels));
      for (let i = 0; i < points.length; i += step) {
        ctx.fillText(points[i].label, xAt(i), hCss - 7);
      }

      // Selected minute band
      if (selectedMinute !== null) {
        ctx.fillStyle = "rgba(245, 158, 11, 0.08)";
        if (resolution === "minute") {
          const idx = points.findIndex((p) => p.min === selectedMinute);
          if (idx >= 0) {
            const bw = points.length > 1 ? plotW / (points.length - 1) : plotW;
            ctx.fillRect(Math.max(padL, xAt(idx) - bw / 2), padT, Math.min(bw, plotW), plotH);
          }
        } else {
          const first = points.findIndex((p) => p.min === selectedMinute);
          let last = first;
          while (last + 1 < points.length && points[last + 1].min === selectedMinute) {
            last++;
          }
          if (first >= 0) {
            ctx.fillRect(xAt(first), padT, Math.max(3, xAt(last) - xAt(first)), plotH);
          }
        }
      }

      const drawLine = (
        getter: (p: ChartPoint) => number | null,
        yFn: (v: number) => number,
        color: string,
        width: number,
        dashed: boolean,
        fillArea: boolean
      ) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        if (dashed) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < points.length; i++) {
          const val = getter(points[i]);
          if (val === null) continue;
          const x = xAt(i);
          const y = yFn(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();

        if (fillArea && started) {
          ctx.lineTo(xAt(points.length - 1), padT + plotH);
          ctx.lineTo(xAt(0), padT + plotH);
          ctx.closePath();
          ctx.fillStyle = "rgba(245, 158, 11, 0.08)";
          ctx.fill();
        }
        ctx.restore();
      };

      if (series.target) drawLine((p) => (p.target > 0 ? p.target : null), yW, "#71717a", 1.2, true, false);
      if (series.w) drawLine((p) => p.w, yW, "#f59e0b", 2, false, true);
      if (series.hr) drawLine((p) => (p.hr > 0 ? p.hr : null), yR, "#f43f5e", 1.75, false, false);
      if (series.rpm) drawLine((p) => (p.rpm > 0 ? p.rpm : null), yR, "#06b6d4", 1.6, false, false);

      // Crosshair
      if (scrubIdx !== null && scrubIdx >= 0 && scrubIdx < points.length) {
        const p = points[scrubIdx];
        const cx = xAt(scrubIdx);
        ctx.strokeStyle = "rgba(244, 244, 245, 0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, padT);
        ctx.lineTo(cx, padT + plotH);
        ctx.stroke();

        const dot = (y: number, col: string) => {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(cx, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#0a0a0c";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        };
        if (series.w) dot(yW(p.w), "#f59e0b");
        if (series.hr && p.hr > 0) dot(yR(p.hr), "#f43f5e");
        if (series.rpm && p.rpm > 0) dot(yR(p.rpm), "#06b6d4");
      }
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [points, series, selectedMinute, scrubIdx, resolution]);

  const activePoint =
    scrubIdx !== null && scrubIdx >= 0 && scrubIdx < points.length
      ? points[scrubIdx]
      : null;

  const handlePointer = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas || points.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const frac = Math.max(0, Math.min(1, (x - metaRef.current.padL) / metaRef.current.plotW));
    const idx = Math.round(frac * (points.length - 1));
    onScrub(idx, points[idx].min);
  };

  return (
    <>
      <div ref={wrapRef} className="chart-canvas-wrap">
        <canvas
          ref={canvasRef}
          onMouseDown={(e) => {
            draggingRef.current = true;
            handlePointer(e.clientX);
          }}
          onMouseMove={(e) => {
            if (draggingRef.current || e.buttons === 0) {
              handlePointer(e.clientX);
            }
          }}
          onMouseUp={() => {
            draggingRef.current = false;
          }}
          onTouchStart={(e) => {
            if (e.touches.length > 0) {
              handlePointer(e.touches[0].clientX);
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length > 0) {
              handlePointer(e.touches[0].clientX);
            }
          }}
        />
      </div>

      <div className="scrub-bar tabular">
        <span>{activePoint ? activePoint.label : "Über den Graph fahren oder tippen"}</span>
        <div className="scrub-metrics">
          {activePoint && (
            <>
              <span style={{ color: "var(--amber)" }}>
                {activePoint.w} W
                {resolution === "minute" ? ` (Max ${activePoint.maxW} W)` : ""}
              </span>
              <span style={{ color: "var(--rose)" }}>
                {activePoint.hr ? `${activePoint.hr} BPM` : "-- BPM"}
              </span>
              <span style={{ color: "var(--cyan)" }}>
                {activePoint.rpm ? `${activePoint.rpm} RPM` : "-- RPM"}
              </span>
            </>
          )}
        </div>
      </div>
    </>
  );
}
