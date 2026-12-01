/**
 * Point d'entrée public (headless) du module de contrôle gestuel MediaPipe.
 * Utilisable directement dans un projet externe (ex. service Angular + Web Audio API)
 * sans effets de bord ni couplage DOM.
 */
export { HandControlEngine, type HandControlEngineDeps } from './handControlEngine.js';
export { MotionAnalyzer } from './motionAnalyzer.js';
export {
  calculatePinch,
  distance,
  distance3D,
  getPalmSize,
  getPinchCenter,
  isFist,
  isPointing,
  isRockHorns,
  isThumbDown,
  isThumbUp,
  isTwoFingers,
} from './handPoseClassifier.js';
export { HandTracker, WASM_CDN_PATH, MODEL_ASSET_PATH } from './tracker.js';
export { setupCamera, stopCamera } from './camera.js';
export { MotionLogger } from './motionLogger.js';
export { RockShaderEffect } from './rockShaderEffect.js';
export { GestureEffectsOverlay } from './gestureEffectsOverlay.js';
export type {
  CameraOptions,
  DualPinchDirection,
  DualPinchEvent,
  DualPinchEventListener,
  DualPinchPhase,
  EngineStatus,
  FadeActionPayload,
  FrameData,
  FrameListener,
  GestureActionBindings,
  GestureActionGuardOptions,
  GestureEvent,
  GestureEventListener,
  GestureName,
  GesturePhase,
  HandControlEngineOptions,
  Handedness,
  HandIndexListener,
  HandPose,
  HandTrackerOptions,
  MotionAnalyzerOptions,
  MotionDirection,
  MotionEvent,
  MotionEventListener,
  Point2D,
  Point3D,
  PointLike,
  ScrubActionPayload,
  SelectionActionPayload,
  StatusListener,
  VolumeActionPayload,
} from './types.js';
