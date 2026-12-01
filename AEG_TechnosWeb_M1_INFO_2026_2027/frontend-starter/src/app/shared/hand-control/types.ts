import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';

export type Handedness = 'Left' | 'Right' | 'Unknown';

export type MotionDirection = 'GAUCHE' | 'DROITE' | 'HAUT' | 'BAS' | 'IMMOBILE';

export type HandPose =
  | 'none'
  | 'pinch'
  | 'point'
  | 'two-fingers'
  | 'rock-horns'
  | 'fist'
  | 'thumb-down'
  | 'thumb-up';

export type GestureName = Exclude<HandPose, 'none'> | 'dual-thumb-down';
export type GesturePhase = 'start' | 'end';

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D extends Point2D {
  z: number;
}

export type PointLike = Point2D | Point3D;

export interface MotionEvent {
  handIndex: number;
  handedness: Handedness;
  direction: MotionDirection;
  velocity: number;
  deltaX: number;
  deltaY: number;
  /** Ratio de pince lissé dans [0, 1] (prêt pour contrôle continu Web Audio API) */
  pinchRatio: number;
  /** Ratio de pince brut de la frame courante dans [0, 1] */
  rawPinchRatio: number;
  /** État de pince filtré par hystérésis */
  isPinching: boolean;
  /** État du geste Cornes du Rock (filtré par anti-rebond) */
  isRockHorns: boolean;
  /** Vrai uniquement sur la frame d'activation du geste Cornes du Rock */
  rockHornsJustActivated: boolean;
  /** Pose principale active détectée sur cette main */
  activePose: HandPose;
  /** Vrai si le geste bimane Double Pinch est actif (permet d'inhiber les actions mono-main) */
  isDualPinchActive: boolean;
  timestamp: number;
}

export interface GestureEvent {
  gesture: GestureName;
  phase: GesturePhase;
  handIndex: number;
  handedness: Handedness;
  timestamp: number;
}

export type DualPinchPhase = 'start' | 'move' | 'end';

export type DualPinchDirection = 'ÉCARTEMENT' | 'RAPPROCHEMENT' | 'IMMOBILE';

export interface DualPinchEvent {
  phase: DualPinchPhase;
  direction: DualPinchDirection;
  /** Distance 2D corrigée du ratio d'aspect entre les deux centres de pinch */
  distance: number;
  /** Distance normalisée par la taille moyenne des paumes (invariante à la profondeur Z) */
  normalizedDistance: number;
  /** Variation incrémentale normalisée depuis le dernier point de référence */
  delta: number;
  /** Valeur équivalente à une molette de souris (scroll wheel), 0 dans la zone morte */
  wheelDelta: number;
  /** Écartement cumulé normalisé depuis le début de la session */
  totalDelta: number;
  /** Ratio d'échelle par rapport à la distance initiale normalisée */
  scale: number;
  /** Vrai tant que les deux pinchs sont actuellement rapprochés ("rejoints") */
  isJoined: boolean;
  /** Vrai si les deux pinchs se sont rejoints au moins une fois durant cette session */
  hasJoined: boolean;
  /** Vrai sur `phase === 'end'` lorsque les pinchs ont été relâchés en position rejointe (désélection) */
  endedJoined: boolean;
  /** Bornes horizontales [left, right] dans [0, 1] corrigées miroir pour sélection sur waveform */
  selectionBounds: [number, number] | null;
  /** Coordonnées normalisées [0..1] des deux centres de pinch (pour rendu canvas) */
  pinchPoints: [Point2D, Point2D] | null;
  timestamp: number;
}

export interface VolumeActionPayload {
  /** Variation suggérée en décibels (positif = +dB vers le haut, négatif = -dB vers le bas) */
  deltaDb: number;
  handIndex: number;
  handedness: Handedness;
  timestamp: number;
}

export interface FadeActionPayload {
  /** Amplitude positive du glissement horizontal dans [0, 1] (permet de moduler la durée du fade) */
  delta: number;
  handIndex: number;
  handedness: Handedness;
  timestamp: number;
}

export interface ScrubActionPayload {
  /** Déplacement horizontal signé (positif = droite / avancer, négatif = gauche / reculer) */
  delta: number;
  direction: 'GAUCHE' | 'DROITE';
  velocity: number;
  handIndex: number;
  handedness: Handedness;
  timestamp: number;
}

export interface SelectionActionPayload {
  /** Borne gauche normalisée [0..1] corrigée miroir */
  left: number;
  /** Borne droite normalisée [0..1] corrigée miroir */
  right: number;
  wheelDelta: number;
  scale: number;
  isJoined: boolean;
  timestamp: number;
}

export interface CameraOptions {
  idealWidth?: number;
  idealHeight?: number;
  facingMode?: VideoFacingModeEnum;
}

export interface HandTrackerOptions {
  wasmPath?: string;
  modelAssetPath?: string;
  numHands?: number;
  minHandDetectionConfidence?: number;
  minHandPresenceConfidence?: number;
  minTrackingConfidence?: number;
  delegate?: 'GPU' | 'CPU';
}

export interface MotionAnalyzerOptions {
  aspectRatio?: number;
  deadzoneThreshold?: number;
  pinchCloseThreshold?: number;
  pinchOpenThreshold?: number;
  pinchSmoothingAlpha?: number;
  rockHornsActivateFrames?: number;
  rockHornsReleaseFrames?: number;
  poseActivateFrames?: number;
  poseReleaseFrames?: number;
  undoActivateFrames?: number;
  /** Durée de maintien (en ms) des 2 pouces bas pour confirmer Revert All Changes (défaut : 1000 ms) */
  dualThumbDownHoldMs?: number;
  dualPinchJoinRatio?: number;
  dualPinchDeadzone?: number;
  dualPinchWheelSensitivity?: number;
  mirrorHandedness?: boolean;
  /** Active la géométrie 3D MediaPipe (désactivé par défaut car le Z monoculaire est bruité à distance) */
  useWorldLandmarks?: boolean;
}

export type EngineStatus = 'idle' | 'initializing' | 'ready' | 'active' | 'error';

export interface FrameData {
  result: HandLandmarkerResult;
  events: MotionEvent[];
  dualPinch: DualPinchEvent | null;
  /** Progression [0..1] du maintien 2 pouces bas avant confirmation Revert All */
  dualThumbDownProgress: number;
  timestamp: number;
}

export interface HandControlEngineOptions {
  camera?: CameraOptions;
  tracker?: HandTrackerOptions;
  analyzer?: MotionAnalyzerOptions;
}

export type MotionEventListener = (event: MotionEvent) => void;
export type GestureEventListener = (event: GestureEvent) => void;
export type DualPinchEventListener = (event: DualPinchEvent) => void;
export type HandIndexListener = (handIndex: number) => void;
export type FrameListener = (frame: FrameData) => void;
export type StatusListener = (status: EngineStatus, message?: string) => void;

export interface GestureActionGuardOptions {
  /** Cooldown global (ms) après une action ponctuelle (Play/Pause, Undo, Redo, Fade). Défaut : 700 ms */
  discreteCooldownMs?: number;
  /** Cooldown global (ms) après un Revert All Changes. Défaut : 1200 ms */
  revertAllCooldownMs?: number;
  /** Cooldown de sortie (ms) après relâchement d'une session continue (Sélection, Volume, Scrub, Rock). Défaut : 450 ms */
  sessionReleaseCooldownMs?: number;
  /** Fenêtre de grâce (ms) avant d'émettre Undo (1 main 👎) pour laisser la 2e main rejoindre en 👎👎 Revert All. Défaut : 250 ms */
  undoGraceMs?: number;
  /** Amplitude horizontale cumulée minimale (fraction de l'écran) pour valider un Fade In / Fade Out. Défaut : 0.06 */
  fadeMinDelta?: number;
}

/**
 * Interface haut niveau permettant de relier directement chaque geste de main
 * à une commande de l'éditeur audio (Web Audio API / Angular).
 */
export interface GestureActionBindings {
  /** Paramètres anti-parasites (cooldowns, verrou de session, fenêtre de grâce Undo) */
  guard?: GestureActionGuardOptions;
  /** 🤏↔️🤏 Sélection de zone [left, right] sur la forme d'onde (2 mains en pinch) */
  onSelectionChange?: (payload: SelectionActionPayload) => void;
  /** 🤏→←🤏 Désélection (2 pinchs rejoints puis relâchés) */
  onSelectionClear?: (event: DualPinchEvent) => void;
  /** 🤏 + ↑/↓ Variation de volume en dB (1 main en pinch, verticale) */
  onVolumeChange?: (payload: VolumeActionPayload) => void;
  /** ☝️ + → Fade In (index tendu glissé vers la droite) */
  onFadeIn?: (payload: FadeActionPayload) => void;
  /** ☝️ + ← Fade Out (index tendu glissé vers la gauche) */
  onFadeOut?: (payload: FadeActionPayload) => void;
  /** ✌️ + ←/→ Scrubbing (déplacement de la tête de lecture) */
  onScrub?: (payload: ScrubActionPayload) => void;
  /** ✊ Play / Pause (poing fermé) */
  onPlayPause?: (event: GestureEvent) => void;
  /** 👎 Annuler / Undo (pouce vers le bas) */
  onUndo?: (event: GestureEvent) => void;
  /** 👍 Rétablir / Redo (pouce vers le haut) */
  onRedo?: (event: GestureEvent) => void;
  /** ⏳ Progression [0..1] pendant le maintien d'1 seconde des 2 pouces bas */
  onRevertAllProgress?: (progress: number) => void;
  /** 👎👎 Revert All Changes (confirmé après maintien d'1 seconde des 2 pouces bas) */
  onRevertAll?: (event: GestureEvent) => void;
  /** 🤘 Activation effet rock / distorsion / loop */
  onRockHornsStart?: (event: GestureEvent) => void;
  /** 🤘 Relâchement effet rock */
  onRockHornsEnd?: (event: GestureEvent) => void;

  // --- Callbacks bas niveau optionnels ---
  onPinchStart?: (event: GestureEvent) => void;
  onPinchChange?: (event: MotionEvent) => void;
  onPinchEnd?: (event: GestureEvent) => void;
  onMove?: (event: MotionEvent) => void;
  onDualPinchStart?: (event: DualPinchEvent) => void;
  onDualPinchWheel?: (event: DualPinchEvent) => void;
  onDualPinchEnd?: (event: DualPinchEvent) => void;
}
