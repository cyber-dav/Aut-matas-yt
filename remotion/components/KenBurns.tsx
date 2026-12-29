import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { BACKGROUND } from "./Text";
import type { Camera } from "../types";

/**
 * Imagen fija con movimiento suave de cámara. `durationInFrames` es la duración visible
 * de la escena (incluidos los fundidos), `fade` los fotogramas de fundido de entrada/salida.
 */
export const KenBurns: React.FC<{
  src: string;
  /** Clip nacido de la imagen, que la releva en el segundo `videoFrom`. Comparten el movimiento de cámara. */
  video?: string;
  videoRate?: number;
  videoFrom?: number;
  camera: Camera;
  durationInFrames: number;
  fade: number;
  fadeIn?: boolean;
  fadeOut?: boolean;
  /** Para vertical: la imagen 16:9 se recorta en el centro y se mueve más en horizontal. */
  vertical?: boolean;
}> = ({ src, video, videoRate = 1, videoFrom = 0, camera, durationInFrames, fade, fadeIn = true, fadeOut = true, vertical = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const videoStart = Math.round(videoFrom * fps);
  const t = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.33, 0, 0.67, 1),
  });
  const zoom = 0.08;
  const base = 1.06;
  const scale =
    camera === "zoom-in" ? base + zoom * t : camera === "zoom-out" ? base + zoom * (1 - t) : base + 0.04;
  const panRange = vertical ? 18 : 3.5; // % del ancho
  const x =
    camera === "pan-left" ? panRange * (0.5 - t) : camera === "pan-right" ? panRange * (t - 0.5) : 0;
  const opacity = Math.min(
    fadeIn && fade > 0 ? interpolate(frame, [0, fade], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1,
    fadeOut && fade > 0
      ? interpolate(frame, [durationInFrames - fade, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : 1,
  );

  return (
    <AbsoluteFill style={{ opacity, overflow: "hidden", backgroundColor: BACKGROUND }}>
      <AbsoluteFill style={{ scale: String(scale), translate: `${x}% 0%` }}>
        {/* En vertical, la imagen sobresale por los lados para que el paneo no enseñe el fondo. */}
        <Img
          src={staticFile(src)}
          style={{ position: "absolute", width: vertical ? "130%" : "100%", maxWidth: "none", left: vertical ? "-15%" : 0, height: "100%", objectFit: "cover" }}
        />
        {video ? (
          <Sequence from={videoStart}>
            {/* Misma altura que la imagen: un clip algo menos ancho (832×480) no cambia de tamaño al relevarla. */}
            <AbsoluteFill
              style={{
                alignItems: "center",
                opacity: videoStart > 0 ? interpolate(frame, [videoStart, videoStart + 0.5 * fps], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1,
              }}
            >
              <OffthreadVideo src={staticFile(video)} playbackRate={videoRate} muted style={{ height: "100%", width: "auto", maxWidth: "none" }} />
            </AbsoluteFill>
          </Sequence>
        ) : null}
      </AbsoluteFill>
      {/* Viñeta para unificar el estilo y mejorar la legibilidad de subtítulos */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%), linear-gradient(to bottom, rgba(0,0,0,0) 65%, rgba(0,0,0,0.45) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};
