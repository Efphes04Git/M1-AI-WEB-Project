/**
 * Fonctions pures de géométrie de main et de classification des poses MediaPipe.
 * Aucune dépendance au DOM ni d'état temporel : 100 % déterministe et testable isolément.
 */
import type { Point2D, Point3D, PointLike } from './types.js';

export const DEFAULT_PINCH_CLOSE_THRESHOLD = 0.35;

const REQUIRED_FULL_HAND_INDICES = [
  0, 2, 3, 4, 5, 6, 8, 9, 10, 12, 14, 16, 17, 18, 20,
] as const;

/**
 * Calcule la distance euclidienne 2D entre deux points (avec correction optionnelle du ratio d'aspect).
 */
export function distance(a: Point2D, b: Point2D, aspectRatio: number = 1): number {
  if (!a || !b) return 0;
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

/**
 * Calcule la distance euclidienne 3D entre deux points (ex. MediaPipe worldLandmarks en mètres).
 */
export function distance3D(a: Point3D, b: Point3D): number {
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function isPoint3D(p: PointLike): p is Point3D {
  return 'z' in p && typeof p.z === 'number' && Number.isFinite(p.z);
}

export function measureDistance(
  a: PointLike,
  b: PointLike,
  aspectRatio: number,
  use3D: boolean
): number {
  if (!a || !b) return 0;
  if (use3D && isPoint3D(a) && isPoint3D(b)) {
    return distance3D(a, b);
  }
  return distance(a, b, aspectRatio);
}

export function hasFullHandLandmarks(landmarks: PointLike[]): boolean {
  if (!landmarks || landmarks.length < 21) return false;
  for (const idx of REQUIRED_FULL_HAND_INDICES) {
    if (!landmarks[idx]) return false;
  }
  return true;
}

/**
 * Détecte si un doigt est tendu, de manière invariante à l'inclinaison de la main.
 */
export function isFingerExtended(
  landmarks: PointLike[],
  tipIdx: number,
  pipIdx: number,
  aspectRatio: number = 1,
  use3D: boolean = false,
  ratioThreshold: number = 1.08
): boolean {
  if (!landmarks || !landmarks[0] || !landmarks[tipIdx] || !landmarks[pipIdx]) {
    return false;
  }
  return (
    measureDistance(landmarks[0], landmarks[tipIdx], aspectRatio, use3D) >
    measureDistance(landmarks[0], landmarks[pipIdx], aspectRatio, use3D) * ratioThreshold
  );
}

export function getPalmSize(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): number {
  if (!landmarks || landmarks.length < 10 || !landmarks[0] || !landmarks[9]) {
    return 0;
  }
  return measureDistance(landmarks[0], landmarks[9], aspectRatio, use3D);
}

export function getPalmRef(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): number {
  return Math.max(
    measureDistance(landmarks[5], landmarks[17], aspectRatio, use3D),
    measureDistance(landmarks[0], landmarks[9], aspectRatio, use3D) * 0.75
  );
}

export function getPinchCenter(landmarks: Point2D[]): Point2D | null {
  if (!landmarks || landmarks.length < 9) return null;
  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  if (!thumbTip || !indexTip) return null;
  return {
    x: (thumbTip.x + indexTip.x) / 2,
    y: (thumbTip.y + indexTip.y) / 2,
  };
}

export function calculatePinch(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false,
  pinchThreshold: number = DEFAULT_PINCH_CLOSE_THRESHOLD
): {
  pinchRatio: number;
  isPinching: boolean;
} {
  if (!landmarks || landmarks.length < 10) {
    return { pinchRatio: 1, isPinching: false };
  }

  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];

  if (!thumbTip || !indexTip || !wrist || !middleMcp) {
    return { pinchRatio: 1, isPinching: false };
  }

  const dPinch = measureDistance(thumbTip, indexTip, aspectRatio, use3D);
  const dPalm = measureDistance(wrist, middleMcp, aspectRatio, use3D);

  let pinchRatio = 1;
  if (dPalm > 1e-6) {
    pinchRatio = Math.min(1, Math.max(0, dPinch / dPalm));
  }

  return { pinchRatio, isPinching: pinchRatio < pinchThreshold };
}

/**
 * 🤘 Cornes du Rock : index & auriculaire tendus, majeur & annulaire repliés, pouce proche paume.
 */
export function isRockHorns(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): boolean {
  if (!hasFullHandLandmarks(landmarks)) return false;
  const palmRef = getPalmRef(landmarks, aspectRatio, use3D);

  return (
    isFingerExtended(landmarks, 8, 6, aspectRatio, use3D, 1.08) &&
    isFingerExtended(landmarks, 20, 18, aspectRatio, use3D, 1.05) &&
    !isFingerExtended(landmarks, 12, 10, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 16, 14, aspectRatio, use3D, 1.12) &&
    measureDistance(landmarks[4], landmarks[9], aspectRatio, use3D) < palmRef * 1.45
  );
}

/**
 * ☝️ Index tendu seul (Fade In → / Fade Out ←) : index tendu, 3 autres doigts repliés.
 */
export function isPointing(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): boolean {
  if (!hasFullHandLandmarks(landmarks)) return false;

  return (
    isFingerExtended(landmarks, 8, 6, aspectRatio, use3D, 1.08) &&
    !isFingerExtended(landmarks, 12, 10, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 16, 14, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 20, 18, aspectRatio, use3D, 1.12)
  );
}

/**
 * ✌️ Deux doigts tendus (Scrubbing ←/→) : index & majeur tendus, annulaire & auriculaire repliés.
 */
export function isTwoFingers(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): boolean {
  if (!hasFullHandLandmarks(landmarks)) return false;

  return (
    isFingerExtended(landmarks, 8, 6, aspectRatio, use3D, 1.08) &&
    isFingerExtended(landmarks, 12, 10, aspectRatio, use3D, 1.08) &&
    !isFingerExtended(landmarks, 16, 14, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 20, 18, aspectRatio, use3D, 1.12)
  );
}

function isThumbVertical(
  landmarks: PointLike[],
  direction: 'up' | 'down',
  aspectRatio: number,
  use3D: boolean
): boolean {
  if (!hasFullHandLandmarks(landmarks)) return false;

  const fourFingersFolded =
    !isFingerExtended(landmarks, 8, 6, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 12, 10, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 16, 14, aspectRatio, use3D, 1.12) &&
    !isFingerExtended(landmarks, 20, 18, aspectRatio, use3D, 1.12);

  if (!fourFingersFolded) return false;

  const thumbMcp = landmarks[2];
  const thumbIp = landmarks[3];
  const thumbTip = landmarks[4];
  const palmSize = getPalmSize(landmarks, aspectRatio, use3D);
  const palmRef = getPalmRef(landmarks, aspectRatio, use3D);
  if (palmSize <= 1e-6) return false;

  const thumbExtended =
    measureDistance(thumbMcp, thumbTip, aspectRatio, use3D) >
      measureDistance(thumbMcp, thumbIp, aspectRatio, use3D) * 1.12 &&
    measureDistance(thumbTip, landmarks[9], aspectRatio, use3D) > palmRef * 0.9;

  if (!thumbExtended) return false;

  // En coordonnées image normalisées, y augmente vers le bas
  const signedDy = direction === 'down' ? thumbTip.y - thumbMcp.y : thumbMcp.y - thumbTip.y;
  const dx = Math.abs(thumbTip.x - thumbMcp.x) * aspectRatio;
  return signedDy > palmSize * 0.32 && signedDy > dx;
}

/**
 * 👎 Pouce vers le bas (Annuler / Undo) : 4 doigts repliés, pouce tendu pointant nettement vers le bas.
 */
export function isThumbDown(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): boolean {
  return isThumbVertical(landmarks, 'down', aspectRatio, use3D);
}

/**
 * 👍 Pouce vers le haut (Rétablir / Redo) : 4 doigts repliés, pouce tendu pointant nettement vers le haut.
 */
export function isThumbUp(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): boolean {
  return isThumbVertical(landmarks, 'up', aspectRatio, use3D);
}

/**
 * ✊ Poing fermé (Play / Pause) : 4 doigts franchement repliés, pouce rabattu, ni pouce bas ni pouce haut.
 */
export function isFist(
  landmarks: PointLike[],
  aspectRatio: number = 1,
  use3D: boolean = false
): boolean {
  if (!hasFullHandLandmarks(landmarks)) return false;
  if (isThumbDown(landmarks, aspectRatio, use3D)) return false;
  if (isThumbUp(landmarks, aspectRatio, use3D)) return false;

  const palmRef = getPalmRef(landmarks, aspectRatio, use3D);
  if (palmRef <= 1e-6) return false;

  return (
    !isFingerExtended(landmarks, 8, 6, aspectRatio, use3D, 1.05) &&
    !isFingerExtended(landmarks, 12, 10, aspectRatio, use3D, 1.05) &&
    !isFingerExtended(landmarks, 16, 14, aspectRatio, use3D, 1.05) &&
    !isFingerExtended(landmarks, 20, 18, aspectRatio, use3D, 1.05) &&
    measureDistance(landmarks[4], landmarks[9], aspectRatio, use3D) < palmRef * 1.15
  );
}
