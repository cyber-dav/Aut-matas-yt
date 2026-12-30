import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { ACCENT, HIGHLIGHT, PAPER, SANS, themeVars } from "./components/Text";
import type { ThumbCrop, ThumbnailProps } from "./types";

/** Con «|» o «*» en el texto se usa el diseño de gancho; sin ellos, el clásico. */
export const Thumbnail: React.FC<ThumbnailProps> = (props) => (/[|*]/.test(props.text) ? <HookThumbnail {...props} /> : <ClassicThumbnail {...props} />);

const FILTER = "contrast(1.2) saturate(1.15)";
const TEXT_WIDTH = 640;

/**
 * Miniatura de gancho: «|» separa líneas y la línea entre *asteriscos* es el golpe, en un rótulo amarillo.
 * Cada línea crece hasta llenar el ancho para que se lea en el móvil.
 */
const HookThumbnail: React.FC<ThumbnailProps> = ({ image, text, align, theme, crop }) => {
  const side = align === "left" ? "to right" : "to left";
  return (
    <AbsoluteFill style={{ ...themeVars(theme), backgroundColor: "#000", overflow: "hidden" }}>
      <Backdrop image={image} align={align} crop={crop} />
      <AbsoluteFill style={{ background: `linear-gradient(${side}, rgba(6,8,14,0.96) 0%, rgba(6,8,14,0.88) 40%, rgba(6,8,14,0) 66%)` }} />
      <AbsoluteFill style={{ justifyContent: "center", alignItems: align === "left" ? "flex-start" : "flex-end", padding: "0 44px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: align === "left" ? "flex-start" : "flex-end" }}>
          {text.split("|").map((raw, i) => {
            const punch = /^\s*\*.*\*\s*$/.test(raw);
            const line = raw.replace(/\*/g, "").trim();
            const fontSize = Math.min(punch ? 210 : 180, (TEXT_WIDTH - (punch ? 48 : 0)) / textEms(line));
            return (
              <div
                key={i}
                style={{
                  fontFamily: SANS,
                  fontWeight: 900,
                  fontSize,
                  lineHeight: punch ? (/Ñ/i.test(line) ? 1.25 : 1.08) : 0.95,
                  whiteSpace: "nowrap",
                  textTransform: "uppercase",
                  ...(punch
                    ? { color: "#0b0d14", backgroundColor: HIGHLIGHT, padding: "0 24px", border: "6px solid #0b0d14", boxShadow: "10px 10px 0 #0b0d14", transform: "rotate(-2deg)" }
                    : { color: "#fff", WebkitTextStroke: "4px #000", paintOrder: "stroke fill", textShadow: "0 6px 0 #000" }),
                }}
              >
                {line}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Ilustración encuadrada; los huecos que deja al desplazarla se rellenan con su reflejo. */
const Backdrop: React.FC<{ image: string; align: "left" | "right"; crop?: ThumbCrop }> = ({ image, align, crop }) => {
  if (!crop) return <Img src={staticFile(image)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: FILTER }} />;
  const w = 1280 * crop.zoom;
  const h = 720 * crop.zoom;
  const left = (align === "left" ? 960 : 320) - (crop.flip ? 1 - crop.x : crop.x) * w;
  const top = Math.min(0, Math.max(720 - h, 360 - crop.y * h));
  return (
    <AbsoluteFill style={{ filter: FILTER }}>
      {[-1, 0, 1].map((k) => (
        <Img key={k} src={staticFile(image)} style={{ position: "absolute", left: left + k * w, top, width: w, height: h, maxWidth: "none", transform: (k !== 0) !== Boolean(crop.flip) ? "scaleX(-1)" : undefined }} />
      ))}
    </AbsoluteFill>
  );
};

/** Ancho aproximado de un texto en mayúsculas (Source Sans 3 Black), en em. */
const textEms = (s: string) =>
  [...s.toUpperCase()].reduce((n, c) => n + (c === " " ? 0.2 : /[IÍ.,:;!¡]/.test(c) ? 0.33 : /[MW]/.test(c) ? 0.86 : /[OÓQGNÑDHUÚ]/.test(c) ? 0.69 : 0.6), 0);

/** Miniatura 1280×720: ilustración contrastada + 2–4 palabras enormes, legibles en móvil. */
const ClassicThumbnail: React.FC<ThumbnailProps> = ({ image, text, align, theme }) => {
  const words = text.trim().split(/\s+/);
  const fontSize = words.join(" ").length > 16 ? 108 : 132;
  return (
    <AbsoluteFill style={{ ...themeVars(theme), backgroundColor: "#000" }}>
      <Img src={staticFile(image)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "contrast(1.25) saturate(1.1) brightness(0.95)" }} />
      <AbsoluteFill
        style={{
          background:
            align === "left"
              ? "linear-gradient(to right, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0) 75%)"
              : "linear-gradient(to left, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0) 75%)",
        }}
      />
      <AbsoluteFill style={{ justifyContent: "center", alignItems: align === "left" ? "flex-start" : "flex-end", padding: "0 56px" }}>
        <div style={{ maxWidth: 700, textAlign: align }}>
          {wrapThumb(words).map((line, i) => (
            <div
              key={i}
              style={{
                fontFamily: SANS,
                fontWeight: 900,
                fontSize,
                lineHeight: 0.98,
                textTransform: "uppercase",
                color: i === 0 ? PAPER : "#fff",
                WebkitTextStroke: "3px #000",
                paintOrder: "stroke fill",
                textShadow: "0 6px 0 #000, 0 0 30px rgba(0,0,0,0.9)",
              }}
            >
              {line.split(" ").map((w, j) => (
                <span key={j} style={{ color: /[¿?!¡]/.test(w) || isAccentWord(w) ? HIGHLIGHT : undefined }}>
                  {j > 0 ? " " : ""}
                  {w}
                </span>
              ))}
            </div>
          ))}
          <div style={{ marginTop: 18, width: 160, height: 10, backgroundColor: ACCENT, marginLeft: align === "right" ? "auto" : 0 }} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const isAccentWord = (w: string) => /^(MITO|MENTIRA|ASESINO|BESTIA|MALDITO|MALDICIÓN|SECRETO|VERDAD)$/i.test(w.replace(/[^\p{L}]/gu, ""));

function wrapThumb(words: string[]): string[] {
  if (words.length <= 2) return words;
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}
