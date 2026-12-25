import { fmtDateShort } from "./format";
import { computeRideStats } from "./rides";
import type { Ride, RideSample } from "./types";

export function buildTcxXml(ride: Ride): string {
  const st = computeRideStats(ride);
  const startMs = new Date(ride.dateIso || Date.now()).getTime();
  const startIso = new Date(startMs).toISOString();
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">',
    "  <Activities>",
    '    <Activity Sport="Biking">',
    `      <Id>${startIso}</Id>`,
    `      <Lap StartTime="${startIso}">`,
    `        <TotalTimeSeconds>${st.dur}</TotalTimeSeconds>`,
    "        <DistanceMeters>0</DistanceMeters>",
    `        <Calories>${Math.round(st.kj * 1.05)}</Calories>`,
  ];

  if (st.avgHr > 0) {
    lines.push(`        <AverageHeartRateBpm><Value>${st.avgHr}</Value></AverageHeartRateBpm>`);
  }
  if (st.maxHr > 0) {
    lines.push(`        <MaximumHeartRateBpm><Value>${st.maxHr}</Value></MaximumHeartRateBpm>`);
  }

  lines.push("        <Intensity>Active</Intensity>");
  lines.push("        <TriggerMethod>Manual</TriggerMethod>");
  lines.push("        <Track>");

  for (const s of ride.samples || []) {
    const [sec, w, hr, rpm] = s;
    const tIso = new Date(startMs + sec * 1000).toISOString();
    lines.push("          <Trackpoint>");
    lines.push(`            <Time>${tIso}</Time>`);
    if (hr > 0) lines.push(`            <HeartRateBpm><Value>${hr}</Value></HeartRateBpm>`);
    if (rpm > 0) lines.push(`            <Cadence>${rpm}</Cadence>`);
    lines.push("            <Extensions><ns3:TPX>");
    lines.push(`              <ns3:Watts>${w || 0}</ns3:Watts>`);
    lines.push("            </ns3:TPX></Extensions>");
    lines.push("          </Trackpoint>");
  }

  lines.push("        </Track>");
  lines.push("      </Lap>");
  lines.push("    </Activity>");
  lines.push("  </Activities>");
  lines.push("</TrainingCenterDatabase>");
  return lines.join("\n");
}

export function parseTcxXml(xmlText: string): Ride {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  const tps = doc.getElementsByTagName("Trackpoint");
  if (!tps || tps.length === 0) {
    throw new Error("Keine Trackpoints in TCX gefunden");
  }

  let startMs: number | null = null;
  const samples: RideSample[] = [];

  for (let i = 0; i < tps.length; i++) {
    const tp = tps[i];
    const timeEl = tp.getElementsByTagName("Time")[0];
    const tMs = timeEl ? Date.parse(timeEl.textContent?.trim() || "") : NaN;
    if (startMs === null && !Number.isNaN(tMs)) startMs = tMs;
    const elapsedSec =
      !Number.isNaN(tMs) && startMs !== null
        ? Math.max(1, Math.round((tMs - startMs) / 1000) || i + 1)
        : i + 1;

    let hr = 0;
    const hrParent = tp.getElementsByTagName("HeartRateBpm")[0];
    if (hrParent) {
      const v = hrParent.getElementsByTagName("Value")[0];
      if (v) hr = parseInt(v.textContent?.trim() || "0", 10) || 0;
    }

    let rpm = 0;
    const cadEl = tp.getElementsByTagName("Cadence")[0];
    if (cadEl) rpm = parseInt(cadEl.textContent?.trim() || "0", 10) || 0;

    let watts = 0;
    const allNodes = tp.getElementsByTagName("*");
    for (let k = 0; k < allNodes.length; k++) {
      const ln = (allNodes[k].localName || allNodes[k].nodeName || "").toLowerCase();
      if (ln === "watts" || ln.endsWith(":watts")) {
        watts = Math.round(parseFloat(allNodes[k].textContent?.trim() || "0")) || 0;
        break;
      }
    }
    samples.push([elapsedSec, watts, hr, rpm, 0]);
  }

  const startIso = startMs ? new Date(startMs).toISOString() : new Date().toISOString();
  const dur = samples.length > 0 ? samples[samples.length - 1][0] : 0;
  return {
    id: "imp_" + Date.now(),
    name: "Import " + fmtDateShort(startIso),
    dateIso: startIso,
    durationSec: dur,
    samples,
  };
}
