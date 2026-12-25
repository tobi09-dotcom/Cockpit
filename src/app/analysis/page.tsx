import { Suspense } from "react";
import { AnalysisApp } from "@/components/AnalysisApp";

export default function AnalysisPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            height: "100dvh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#71717a",
            fontSize: 13,
          }}
        >
          Analyse wird geladen…
        </div>
      }
    >
      <AnalysisApp />
    </Suspense>
  );
}
