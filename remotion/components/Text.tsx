import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Theme, TimelineCue } from "../types";

export const SERIF = "'Cormorant Garamond', Georgia, serif";
export const SANS = "'Source Sans 3', 'Helvetica Neue', Arial, sans-serif";
// Colores del canal: los fija themeVars() en la raíz de cada composición; los valores de aquí son los de Folio enterrado.
export const ACCENT = "var(--accent, #9e1b1b)";
export const PAPER = "var(--paper, #efe4cf)";
export const MUTED = "var(--muted, #c9b99a)";
export const BACKGROUND = "var(--background, #0b0806)";
export const HIGHLIGHT = "var(--highlight, #e33b2e)";

export const themeVars = (t?: Theme) =>
  (t ? { "--accent": t.accent, "--paper": t.paper, "--muted": t.muted, "--background": t.background, "--highlight": t.highlight } : {}) as React.CSSProperties;

/** Subtítulos quemados: máx. 2 líneas, sombra marcada. `vertical` = estilo Shorts (grande y centrado). */
export const Subtitles: React.FC<{ cues: TimelineCue[]; vertical?: boolean }> = ({ cues, vertical = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const cue = cues.find((c) => t >= c.start && t < c.end);
  if (!cue) return null;
  return (
    <AbsoluteFill
      style={{
        justifyContent: vertical ? "center" : "flex-end",
        alignItems: "center",
        paddingBottom: vertical ? 0 : 70,
        paddingTop: vertical ? 620 : 0,
      }}
    >
      <div
        style={{
          fontFamily: SANS,
          fontWeight: vertical ? 800 : 600,
          fontSize: vertical ? 74 : 48,
          lineHeight: 1.22,
          color: "#fff",
          textAlign: "center",
          maxWidth: vertical ? 940 : 1500,
          padding: vertical ? "0 40px" : "6px 22px",
          textShadow: "0 0 6px rgba(0,0,0,0.95), 0 3px 10px rgba(0,0,0,0.9), 0 0 2px #000",
          WebkitTextStroke: vertical ? "2px rgba(0,0,0,0.65)" : undefined,
          paintOrder: "stroke fill",
          textTransform: vertical ? "uppercase" : undefined,
        }}
      >
        {cue.lines.map((l, i) => (
          <div key={i}>{l}</div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** Rótulo elegante (fecha/lugar) en la esquina superior izquierda. */
export const Lower: React.FC<{ text: string; durationInFrames: number; caption?: boolean }> = ({ text, durationInFrames, caption = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const visible = Math.min(durationInFrames, 5 * fps);
  const opacity = interpolate(frame, [0, 12, visible - 15, visible], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const lineW = interpolate(frame, [0, 20], [0, 120], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (caption) {
    return (
      <AbsoluteFill style={{ padding: "64px 80px", opacity, alignItems: "flex-start" }}>
        <div
          style={{
            fontFamily: SANS,
            fontWeight: 800,
            fontSize: 42,
            color: "#111",
            backgroundColor: HIGHLIGHT,
            border: "5px solid #111",
            boxShadow: "8px 8px 0 #111",
            padding: "8px 24px 10px",
          }}
        >
          {text}
        </div>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ padding: "70px 90px", opacity }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ width: lineW, height: 3, backgroundColor: ACCENT }} />
        <div
          style={{
            fontFamily: SERIF,
            fontStyle: "italic",
            fontWeight: 600,
            fontSize: 44,
            color: PAPER,
            letterSpacing: 1,
            textShadow: "0 2px 12px rgba(0,0,0,0.9)",
          }}
        >
          {text}
        </div>
      </div>
    </AbsoluteFill>
  );
};
