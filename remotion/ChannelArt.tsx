import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { ACCENT, PAPER, SERIF } from "./components/Text";

export interface AvatarProps {
  [key: string]: unknown;
  image: string;
  monogram: string;
}

/** Foto de perfil 800×800. YouTube la recorta en círculo: todo lo importante va en el centro. */
export const Avatar: React.FC<AvatarProps> = ({ image, monogram }) => (
  <AbsoluteFill style={{ backgroundColor: "#0b0806" }}>
    <Img src={staticFile(image)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "contrast(1.2) brightness(0.9)" }} />
    <AbsoluteFill style={{ background: "radial-gradient(circle at center, rgba(0,0,0,0) 30%, rgba(0,0,0,0.75) 72%)" }} />
    {monogram ? (
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 150 }}>
        <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 150, color: PAPER, letterSpacing: 6, textShadow: "0 4px 24px #000, 0 0 3px #000" }}>
          {monogram}
        </div>
        <div style={{ width: 120, height: 6, backgroundColor: ACCENT, marginTop: 4 }} />
      </AbsoluteFill>
    ) : null}
  </AbsoluteFill>
);

export interface BannerProps {
  [key: string]: unknown;
  image: string;
  name: string;
  tagline: string;
}

/**
 * Banner 2560×1440. Zona segura visible en todos los dispositivos: 1546×423 centrada.
 * El nombre y el lema van dentro de esa zona; el resto es ambiente para TV y escritorio.
 */
export const Banner: React.FC<BannerProps> = ({ image, name, tagline }) => (
  <AbsoluteFill style={{ backgroundColor: "#0b0806" }}>
    <Img src={staticFile(image)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "brightness(0.55) contrast(1.15)" }} />
    <AbsoluteFill style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.25), rgba(0,0,0,0.1) 40%, rgba(0,0,0,0.1) 60%, rgba(0,0,0,0.45))" }} />
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <div style={{ width: 1546, height: 423, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: 18 }}>
        <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 128, color: PAPER, letterSpacing: 14, textTransform: "uppercase", whiteSpace: "nowrap", textShadow: "0 6px 30px rgba(0,0,0,0.95)" }}>
          {name}
        </div>
        <div style={{ width: 360, height: 5, backgroundColor: ACCENT }} />
        <div style={{ fontFamily: SERIF, fontStyle: "italic", fontWeight: 600, fontSize: 56, color: "#d8c9aa", textShadow: "0 3px 16px #000" }}>{tagline}</div>
      </div>
    </AbsoluteFill>
  </AbsoluteFill>
);
