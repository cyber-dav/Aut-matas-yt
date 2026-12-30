/** Props compartidas entre el pipeline (Node) y las composiciones de Remotion. */

export type Camera = "zoom-in" | "zoom-out" | "pan-left" | "pan-right";

/** Colores del canal; los componentes los leen como variables CSS (ver components/Text.tsx). */
export interface Theme {
  background: string;
  paper: string;
  muted: string;
  accent: string;
  highlight: string;
  outroText: string;
  labelStyle?: "line" | "caption";
}

export interface TimelineScene {
  id: number;
  /** Ruta relativa a la carpeta public del render (staticFile). */
  image: string;
  /** Clip de vídeo (ruta relativa) que da vida a la imagen, y su velocidad de reproducción. */
  video?: string;
  videoRate?: number;
  /** Segundos de ilustración antes de que empiece el clip. */
  videoFrom?: number;
  camera: Camera;
  /** Segundos absolutos en el vídeo final. */
  start: number;
  end: number;
  onScreenText?: string | null;
}

export interface TimelineCue {
  start: number;
  end: number;
  lines: string[];
}

export interface EpisodeProps {
  [key: string]: unknown;
  channelName: string;
  theme?: Theme;
  tagline: string;
  title: string;
  fps: number;
  width: number;
  height: number;
  introSeconds: number;
  outroSeconds: number;
  crossfadeSeconds: number;
  totalSeconds: number;
  audio: string;
  scenes: TimelineScene[];
  cues: TimelineCue[];
  /** Imagen de fondo de la pantalla final. */
  outroImage: string;
}

export interface ShortProps {
  [key: string]: unknown;
  channelName: string;
  theme?: Theme;
  fps: number;
  totalSeconds: number;
  audio: string;
  hook: string;
  cta: string;
  ctaSeconds: number;
  scenes: TimelineScene[];
  cues: TimelineCue[];
}

export interface ThumbnailProps {
  [key: string]: unknown;
  image: string;
  text: string;
  channelName: string;
  theme?: Theme;
  /** Posición del texto. */
  align: "left" | "right";
  /** Encuadre de una ilustración existente; si falta, la imagen ocupa todo el fondo. */
  crop?: ThumbCrop;
}

/** Coloca el punto (x, y) de la ilustración (0–1) en el centro del lado libre de texto. */
export interface ThumbCrop {
  x: number;
  y: number;
  zoom: number;
  flip?: boolean;
}
