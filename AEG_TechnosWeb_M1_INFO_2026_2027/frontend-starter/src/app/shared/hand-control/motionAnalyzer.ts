/**
 * Analyseur de mouvements et de gestes MediaPipe (sans dépendance DOM).
 * Calcule vélocité, direction dominante, pinch lissé avec hystérésis,
 * poses discrètes (Cornes du Rock, Index pointé, Deux doigts, Poing, Pouce bas)
 * avec anti-rebond symétrique, et Double Pinch bimane (sélection / scroll wheel).
 */
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type {
  DualPinchDirection,
  DualPinchEvent,
  DualPinchEventListener,
  GestureEvent,
  GestureEventListener,
  Handedness,
  HandIndexListener,
  HandPose,
  MotionAnalyzerOptions,
  MotionDirection,
  MotionEvent,
  MotionEventListener,
  Point2D,
  Point3D,
  PointLike,
} from './types.js';

import {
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

export { distance, distance3D };

type DebouncedPoseKey =
  | 'rock-horns'
  | 'point'
  | 'two-fingers'
  | 'fist'
  | 'thumb-down'
  | 'thumb-up';

const DEBOUNCED_POSE_KEYS: readonly DebouncedPoseKey[] = [
  'rock-horns',
  'thumb-down',
  'thumb-up',
  'fist',
  'two-fingers',
  'point',
];

interface PoseDebounceState {
  activeFrames: number;
  releaseFrames: number;
  isActive: boolean;
}

function createPoseStates(): Record<DebouncedPoseKey, PoseDebounceState> {
  return {
    'rock-horns': { activeFrames: 0, releaseFrames: 0, isActive: false },
    point: { activeFrames: 0, releaseFrames: 0, isActive: false },
    'two-fingers': { activeFrames: 0, releaseFrames: 0, isActive: false },
    fist: { activeFrames: 0, releaseFrames: 0, isActive: false },
    'thumb-down': { activeFrames: 0, releaseFrames: 0, isActive: false },
    'thumb-up': { activeFrames: 0, releaseFrames: 0, isActive: false },
  };
}

function updatePoseDebounce(
  state: PoseDebounceState,
  rawMatch: boolean,
  activateFrames: number,
  releaseFrames: number
): { activated: boolean; deactivated: boolean } {
  const wasActive = state.isActive;
  if (wasActive) {
    if (rawMatch) {
      state.activeFrames += 1;
      state.releaseFrames = 0;
    } else {
      state.releaseFrames += 1;
      if (state.releaseFrames >= releaseFrames) {
        state.isActive = false;
        state.activeFrames = 0;
        state.releaseFrames = 0;
      }
    }
  } else if (rawMatch) {
    state.activeFrames += 1;
    if (state.activeFrames >= activateFrames) {
      state.isActive = true;
      state.releaseFrames = 0;
    }
  } else {
    state.activeFrames = 0;
  }

  return {
    activated: !wasActive && state.isActive,
    deactivated: wasActive && !state.isActive,
  };
}

interface SlotState {
  lastWristX: number;
  lastWristY: number;
  anchorWristX: number;
  anchorWristY: number;
  anchorTimestamp: number;
  timestamp: number;
  handedness: Handedness;
  smoothedPinchRatio: number;
  isPinching: boolean;
  poses: Record<DebouncedPoseKey, PoseDebounceState>;
}

interface DualPinchState {
  startNormalizedDistance: number;
  prevNormalizedDistance: number;
  lastNormalizedDistance: number;
  lastRawDistance: number;
  lastSelectionBounds: [number, number];
  lastIsJoined: boolean;
  hasJoined: boolean;
}

interface DetectedHandInfo {
  landmarks: Point2D[];
  worldLandmarks: Point3D[] | null;
  handedness: Handedness;
  wrist: Point2D;
}

const DEFAULT_ANALYZER_OPTIONS: Required<MotionAnalyzerOptions> = {
  aspectRatio: 1,
  deadzoneThreshold: 0.015,
  pinchCloseThreshold: 0.35,
  pinchOpenThreshold: 0.42,
  pinchSmoothingAlpha: 0.75,
  rockHornsActivateFrames: 3,
  rockHornsReleaseFrames: 3,
  poseActivateFrames: 3,
  poseReleaseFrames: 3,
  undoActivateFrames: 5,
  dualThumbDownHoldMs: 1000,
  dualPinchJoinRatio: 0.85,
  dualPinchDeadzone: 0.02,
  dualPinchWheelSensitivity: 250,
  mirrorHandedness: false,
  useWorldLandmarks: false,
};

export class MotionAnalyzer {
  public static readonly DEADZONE_THRESHOLD = DEFAULT_ANALYZER_OPTIONS.deadzoneThreshold;
  public static readonly PINCH_THRESHOLD = DEFAULT_ANALYZER_OPTIONS.pinchCloseThreshold;
  public static readonly PINCH_OPEN_THRESHOLD = DEFAULT_ANALYZER_OPTIONS.pinchOpenThreshold;
  public static readonly ROCK_HORNS_FRAMES_THRESHOLD =
    DEFAULT_ANALYZER_OPTIONS.rockHornsActivateFrames;
  public static readonly ROCK_HORNS_RELEASE_FRAMES =
    DEFAULT_ANALYZER_OPTIONS.rockHornsReleaseFrames;
  public static readonly DUAL_THUMB_DOWN_HOLD_MS = DEFAULT_ANALYZER_OPTIONS.dualThumbDownHoldMs;
  public static readonly DUAL_PINCH_JOIN_RATIO = DEFAULT_ANALYZER_OPTIONS.dualPinchJoinRatio;
  public static readonly DUAL_PINCH_DEADZONE = DEFAULT_ANALYZER_OPTIONS.dualPinchDeadzone;
  public static readonly DUAL_PINCH_WHEEL_SENSITIVITY =
    DEFAULT_ANALYZER_OPTIONS.dualPinchWheelSensitivity;

  public static readonly distance = distance;
  public static readonly distance3D = distance3D;

  private readonly options: Required<MotionAnalyzerOptions>;
  private slots: (SlotState | null)[] = [null, null];
  private dualPinchState: DualPinchState | null = null;
  private lastDualPinchEvent: DualPinchEvent | null = null;
  private dualThumbDownHold: {
    startTimestamp: number | null;
    releaseFrames: number;
    isTriggered: boolean;
    progress: number;
  } = {
    startTimestamp: null,
    releaseFrames: 0,
    isTriggered: false,
    progress: 0,
  };

  private motionListeners: MotionEventListener[] = [];
  private gestureListeners: GestureEventListener[] = [];
  private handDetectedListeners: HandIndexListener[] = [];
  private handLostListeners: HandIndexListener[] = [];
  private dualPinchListeners: DualPinchEventListener[] = [];

  constructor(options: MotionAnalyzerOptions = {}) {
    this.options = { ...DEFAULT_ANALYZER_OPTIONS, ...options };
  }

  /**
   * Met à jour le ratio d'aspect (videoWidth / videoHeight) pour corriger les distances 2D.
   */
  public setAspectRatio(aspectRatio: number): void {
    if (Number.isFinite(aspectRatio) && aspectRatio > 0) {
      this.options.aspectRatio = aspectRatio;
    }
  }

  public get aspectRatio(): number {
    return this.options.aspectRatio;
  }

  public get isDualPinchActive(): boolean {
    return this.dualPinchState !== null;
  }

  public get isDualThumbDownActive(): boolean {
    return this.dualThumbDownHold.isTriggered;
  }

  public get dualThumbDownProgress(): number {
    return this.dualThumbDownHold.progress;
  }

  public get currentDualPinchEvent(): DualPinchEvent | null {
    return this.lastDualPinchEvent;
  }

  public get isRockHornsActive(): boolean {
    return this.slots.some((s) => s !== null && s.poses['rock-horns'].isActive);
  }

  public getRockFrames(handIndex: number = 0): number {
    return this.slots[handIndex]?.poses['rock-horns'].activeFrames ?? 0;
  }

  public isRockHornsActiveForHand(handIndex: number = 0): boolean {
    return this.slots[handIndex]?.poses['rock-horns'].isActive ?? false;
  }

  public static readonly isRockHorns = isRockHorns;
  public static readonly isPointing = isPointing;
  public static readonly isTwoFingers = isTwoFingers;
  public static readonly isThumbDown = isThumbDown;
  public static readonly isThumbUp = isThumbUp;
  public static readonly isFist = isFist;

  public isRockHorns(landmarks: PointLike[], use3D: boolean = false): boolean {
    return isRockHorns(landmarks, this.options.aspectRatio, use3D);
  }

  public onMotion(listener: MotionEventListener): () => void {
    this.motionListeners.push(listener);
    return () => {
      this.motionListeners = this.motionListeners.filter((l) => l !== listener);
    };
  }

  public onGesture(listener: GestureEventListener): () => void {
    this.gestureListeners.push(listener);
    return () => {
      this.gestureListeners = this.gestureListeners.filter((l) => l !== listener);
    };
  }

  public onHandDetected(listener: HandIndexListener): () => void {
    this.handDetectedListeners.push(listener);
    return () => {
      this.handDetectedListeners = this.handDetectedListeners.filter((l) => l !== listener);
    };
  }

  public onHandLost(listener: HandIndexListener): () => void {
    this.handLostListeners.push(listener);
    return () => {
      this.handLostListeners = this.handLostListeners.filter((l) => l !== listener);
    };
  }

  public onDualPinch(listener: DualPinchEventListener): () => void {
    this.dualPinchListeners.push(listener);
    return () => {
      this.dualPinchListeners = this.dualPinchListeners.filter((l) => l !== listener);
    };
  }

  /**
   * Réinitialise l'état interne de l'analyseur et clôture proprement tous les gestes actifs.
   */
  public reset(timestamp: number = performance.now()): void {
    const endDualEvent = this.buildEndDualPinch(timestamp);
    if (endDualEvent) {
      this.emitDualPinch(endDualEvent);
    }

    const endDualThumbDown = this.resetDualThumbDown(timestamp);
    if (endDualThumbDown) {
      this.emitGesture(endDualThumbDown);
    }

    for (let i = 0; i < 2; i++) {
      const slot = this.slots[i];
      if (slot !== null) {
        for (const endGesture of this.collectSlotEndGestures(slot, i, timestamp)) {
          this.emitGesture(endGesture);
        }
        this.slots[i] = null;
        this.emitHandLost(i);
      }
    }
  }

  private resetDualThumbDown(timestamp: number): GestureEvent | null {
    const wasTriggered = this.dualThumbDownHold.isTriggered;
    this.dualThumbDownHold.startTimestamp = null;
    this.dualThumbDownHold.releaseFrames = 0;
    this.dualThumbDownHold.isTriggered = false;
    this.dualThumbDownHold.progress = 0;

    if (!wasTriggered) return null;
    return {
      gesture: 'dual-thumb-down',
      phase: 'end',
      handIndex: -1,
      handedness: 'Unknown',
      timestamp,
    };
  }

  private collectSlotEndGestures(
    slot: SlotState,
    handIndex: number,
    timestamp: number
  ): GestureEvent[] {
    const ended: GestureEvent[] = [];
    for (const key of DEBOUNCED_POSE_KEYS) {
      if (slot.poses[key].isActive) {
        ended.push({
          gesture: key,
          phase: 'end',
          handIndex,
          handedness: slot.handedness,
          timestamp,
        });
      }
    }
    if (slot.isPinching) {
      ended.push({
        gesture: 'pinch',
        phase: 'end',
        handIndex,
        handedness: slot.handedness,
        timestamp,
      });
    }
    return ended;
  }

  public static readonly getPinchCenter = getPinchCenter;
  public static readonly getPalmSize = getPalmSize;
  public static readonly calculatePinch = calculatePinch;

  public analyze(
    landmarks: Point2D[],
    timestamp: number = performance.now(),
    worldLandmarks: Point3D[] | null = null
  ): MotionEvent {
    return this.analyzeHand(landmarks, 0, 'Right', timestamp, worldLandmarks);
  }

  public analyzeHand(
    landmarks: Point2D[],
    handIndex: number,
    handedness: Handedness,
    timestamp: number,
    worldLandmarks: Point3D[] | null = null
  ): MotionEvent {
    const { event, gestureTransitions } = this.computeHandState(
      landmarks,
      handIndex,
      handedness,
      timestamp,
      worldLandmarks
    );

    this.emitMotion(event);
    for (const gesture of gestureTransitions) {
      this.emitGesture(gesture);
    }

    return event;
  }

  private getPoseThresholds(key: DebouncedPoseKey): { activate: number; release: number } {
    if (key === 'rock-horns') {
      return {
        activate: this.options.rockHornsActivateFrames,
        release: this.options.rockHornsReleaseFrames,
      };
    }
    if (key === 'thumb-down' || key === 'thumb-up' || key === 'fist') {
      return {
        activate: this.options.undoActivateFrames,
        release: this.options.poseReleaseFrames,
      };
    }
    return {
      activate: this.options.poseActivateFrames,
      release: this.options.poseReleaseFrames,
    };
  }

  private resolveActivePose(slot: SlotState): HandPose {
    for (const key of DEBOUNCED_POSE_KEYS) {
      if (slot.poses[key].isActive) {
        if (key === 'point' && slot.isPinching) continue;
        return key;
      }
    }
    if (slot.isPinching) return 'pinch';
    return 'none';
  }

  private computeHandState(
    landmarks: Point2D[],
    handIndex: number,
    handedness: Handedness,
    timestamp: number,
    worldLandmarks: Point3D[] | null
  ): { event: MotionEvent; gestureTransitions: GestureEvent[] } {
    const wrist = landmarks[0] ?? { x: 0, y: 0 };
    const use3D = Boolean(
      this.options.useWorldLandmarks && worldLandmarks && worldLandmarks.length >= 21
    );
    const poseLandmarks: PointLike[] = use3D ? worldLandmarks! : landmarks;
    const ar = this.options.aspectRatio;

    const { pinchRatio: rawPinchRatio } = MotionAnalyzer.calculatePinch(poseLandmarks, ar, use3D);
    const rawPoses: Record<DebouncedPoseKey, boolean> = {
      'rock-horns': MotionAnalyzer.isRockHorns(poseLandmarks, ar, use3D),
      'thumb-down': MotionAnalyzer.isThumbDown(poseLandmarks, ar, use3D),
      'thumb-up': MotionAnalyzer.isThumbUp(poseLandmarks, ar, use3D),
      fist: MotionAnalyzer.isFist(poseLandmarks, ar, use3D),
      'two-fingers': MotionAnalyzer.isTwoFingers(poseLandmarks, ar, use3D),
      point: MotionAnalyzer.isPointing(poseLandmarks, ar, use3D),
    };

    const existingSlot = this.slots[handIndex];
    const gestureTransitions: GestureEvent[] = [];

    // Première détection sur ce slot
    if (!existingSlot) {
      const poses = createPoseStates();
      const isPinching = rawPinchRatio < this.options.pinchCloseThreshold;

      for (const key of DEBOUNCED_POSE_KEYS) {
        const { activate, release } = this.getPoseThresholds(key);
        const match = key === 'point' ? rawPoses[key] && !isPinching : rawPoses[key];
        const { activated } = updatePoseDebounce(poses[key], match, activate, release);
        if (activated) {
          gestureTransitions.push({ gesture: key, phase: 'start', handIndex, handedness, timestamp });
        }
      }

      if (isPinching) {
        gestureTransitions.push({
          gesture: 'pinch',
          phase: 'start',
          handIndex,
          handedness,
          timestamp,
        });
      }

      const newSlot: SlotState = {
        lastWristX: wrist.x,
        lastWristY: wrist.y,
        anchorWristX: wrist.x,
        anchorWristY: wrist.y,
        anchorTimestamp: timestamp,
        timestamp,
        handedness,
        smoothedPinchRatio: rawPinchRatio,
        isPinching,
        poses,
      };
      this.slots[handIndex] = newSlot;

      const isRockHornsActive = poses['rock-horns'].isActive;
      const event: MotionEvent = {
        handIndex,
        handedness,
        direction: 'IMMOBILE',
        velocity: 0,
        deltaX: 0,
        deltaY: 0,
        pinchRatio: rawPinchRatio,
        rawPinchRatio,
        isPinching,
        isRockHorns: isRockHornsActive,
        rockHornsJustActivated: isRockHornsActive,
        activePose: this.resolveActivePose(newSlot),
        isDualPinchActive: this.isDualPinchActive,
        timestamp,
      };

      return { event, gestureTransitions };
    }

    // Lissage EMA du pinchRatio + hystérésis sur isPinching
    const wasPinching = existingSlot.isPinching;
    const alpha = this.options.pinchSmoothingAlpha;
    const smoothedPinchRatio =
      existingSlot.smoothedPinchRatio + alpha * (rawPinchRatio - existingSlot.smoothedPinchRatio);
    existingSlot.smoothedPinchRatio = smoothedPinchRatio;

    if (existingSlot.isPinching) {
      if (smoothedPinchRatio > this.options.pinchOpenThreshold) {
        existingSlot.isPinching = false;
      }
    } else if (smoothedPinchRatio < this.options.pinchCloseThreshold) {
      existingSlot.isPinching = true;
    }

    if (!wasPinching && existingSlot.isPinching) {
      gestureTransitions.push({
        gesture: 'pinch',
        phase: 'start',
        handIndex,
        handedness,
        timestamp,
      });
    } else if (wasPinching && !existingSlot.isPinching) {
      gestureTransitions.push({
        gesture: 'pinch',
        phase: 'end',
        handIndex,
        handedness,
        timestamp,
      });
    }

    // Anti-rebond symétrique factorisé pour toutes les poses discrètes
    let rockHornsJustActivated = false;
    for (const key of DEBOUNCED_POSE_KEYS) {
      const { activate, release } = this.getPoseThresholds(key);
      const match = key === 'point' ? rawPoses[key] && !existingSlot.isPinching : rawPoses[key];
      const { activated, deactivated } = updatePoseDebounce(
        existingSlot.poses[key],
        match,
        activate,
        release
      );
      if (activated) {
        if (key === 'rock-horns') rockHornsJustActivated = true;
        gestureTransitions.push({ gesture: key, phase: 'start', handIndex, handedness, timestamp });
      } else if (deactivated) {
        gestureTransitions.push({ gesture: key, phase: 'end', handIndex, handedness, timestamp });
      }
    }

    // Calcul du déplacement depuis l'ancre avec correction miroir et ratio d'aspect
    const rawDeltaX = -(wrist.x - existingSlot.anchorWristX);
    const rawDeltaY = wrist.y - existingSlot.anchorWristY;
    const moveDistance = distance(
      wrist,
      { x: existingSlot.anchorWristX, y: existingSlot.anchorWristY },
      ar
    );

    let deltaX = 0;
    let deltaY = 0;
    let velocity = 0;
    let direction: MotionDirection = 'IMMOBILE';

    if (moveDistance >= this.options.deadzoneThreshold) {
      deltaX = rawDeltaX === 0 ? 0 : rawDeltaX;
      deltaY = rawDeltaY === 0 ? 0 : rawDeltaY;

      const deltaT = (timestamp - existingSlot.anchorTimestamp) / 1000;
      velocity = deltaT > 0 ? moveDistance / deltaT : 0;

      if (Math.abs(deltaX * ar) > Math.abs(deltaY)) {
        direction = deltaX > 0 ? 'DROITE' : 'GAUCHE';
      } else {
        direction = deltaY > 0 ? 'BAS' : 'HAUT';
      }

      existingSlot.anchorWristX = wrist.x;
      existingSlot.anchorWristY = wrist.y;
      existingSlot.anchorTimestamp = timestamp;
    }

    existingSlot.lastWristX = wrist.x;
    existingSlot.lastWristY = wrist.y;
    existingSlot.timestamp = timestamp;
    existingSlot.handedness = handedness;

    const event: MotionEvent = {
      handIndex,
      handedness,
      direction,
      velocity,
      deltaX,
      deltaY,
      pinchRatio: smoothedPinchRatio,
      rawPinchRatio,
      isPinching: existingSlot.isPinching,
      isRockHorns: existingSlot.poses['rock-horns'].isActive,
      rockHornsJustActivated,
      activePose: this.resolveActivePose(existingSlot),
      isDualPinchActive: this.isDualPinchActive,
      timestamp,
    };

    return { event, gestureTransitions };
  }

  private parseHandedness(categoryName: string | undefined): Handedness {
    if (categoryName !== 'Left' && categoryName !== 'Right') {
      return 'Unknown';
    }
    if (this.options.mirrorHandedness) {
      return categoryName === 'Left' ? 'Right' : 'Left';
    }
    return categoryName;
  }

  public processResult(result: HandLandmarkerResult, timestamp: number): MotionEvent[] {
    const rawHands = result.landmarks ?? [];
    const rawWorldHands = result.worldLandmarks ?? [];
    const handednessCategories = result.handedness ?? [];

    const detectedCount = Math.min(rawHands.length, 2);
    const motionEvents: MotionEvent[] = [];

    if (detectedCount === 0) {
      const endDualEvent = this.buildEndDualPinch(timestamp);
      if (endDualEvent) {
        this.emitDualPinch(endDualEvent);
      }

      const endDualThumbDown = this.resetDualThumbDown(timestamp);
      if (endDualThumbDown) {
        this.emitGesture(endDualThumbDown);
      }

      for (let i = 0; i < 2; i++) {
        const slot = this.slots[i];
        if (slot !== null) {
          for (const endGesture of this.collectSlotEndGestures(slot, i, timestamp)) {
            this.emitGesture(endGesture);
          }
          this.slots[i] = null;
          this.emitHandLost(i);
        }
      }
      return motionEvents;
    }

    const detectedHands: DetectedHandInfo[] = [];
    for (let i = 0; i < detectedCount; i++) {
      const landmarks = rawHands[i];
      const world = rawWorldHands[i];
      const cat = handednessCategories[i]?.[0]?.categoryName;
      detectedHands.push({
        landmarks,
        worldLandmarks: world && world.length >= 21 ? world : null,
        handedness: this.parseHandedness(cat),
        wrist: landmarks[0] ?? { x: 0, y: 0 },
      });
    }

    const newSlotAssignment: (DetectedHandInfo | null)[] = [null, null];

    const calcCost = (slot: SlotState, hand: DetectedHandInfo): number => {
      const spatialDist = distance(
        hand.wrist,
        { x: slot.lastWristX, y: slot.lastWristY },
        this.options.aspectRatio
      );
      const handednessPenalty =
        hand.handedness !== 'Unknown' &&
        slot.handedness !== 'Unknown' &&
        hand.handedness !== slot.handedness
          ? 0.15
          : 0;
      return spatialDist + handednessPenalty;
    };

    const s0Active = this.slots[0] !== null;
    const s1Active = this.slots[1] !== null;

    if (s0Active && s1Active) {
      const slot0 = this.slots[0]!;
      const slot1 = this.slots[1]!;

      if (detectedHands.length === 2) {
        const costDirect = calcCost(slot0, detectedHands[0]) + calcCost(slot1, detectedHands[1]);
        const costCross = calcCost(slot0, detectedHands[1]) + calcCost(slot1, detectedHands[0]);
        if (costDirect <= costCross) {
          newSlotAssignment[0] = detectedHands[0];
          newSlotAssignment[1] = detectedHands[1];
        } else {
          newSlotAssignment[0] = detectedHands[1];
          newSlotAssignment[1] = detectedHands[0];
        }
      } else {
        const cost0 = calcCost(slot0, detectedHands[0]);
        const cost1 = calcCost(slot1, detectedHands[0]);
        if (cost0 <= cost1) {
          newSlotAssignment[0] = detectedHands[0];
        } else {
          newSlotAssignment[1] = detectedHands[0];
        }
      }
    } else if (s0Active || s1Active) {
      const activeSlotIdx = s0Active ? 0 : 1;
      const inactiveSlotIdx = s0Active ? 1 : 0;
      const activeSlot = this.slots[activeSlotIdx]!;

      if (detectedHands.length === 1) {
        newSlotAssignment[activeSlotIdx] = detectedHands[0];
      } else {
        const cost0 = calcCost(activeSlot, detectedHands[0]);
        const cost1 = calcCost(activeSlot, detectedHands[1]);
        if (cost0 <= cost1) {
          newSlotAssignment[activeSlotIdx] = detectedHands[0];
          newSlotAssignment[inactiveSlotIdx] = detectedHands[1];
        } else {
          newSlotAssignment[activeSlotIdx] = detectedHands[1];
          newSlotAssignment[inactiveSlotIdx] = detectedHands[0];
        }
      }
    } else {
      newSlotAssignment[0] = detectedHands[0];
      if (detectedHands.length > 1) {
        newSlotAssignment[1] = detectedHands[1];
      }
    }

    const slotEvents: (MotionEvent | null)[] = [null, null];
    const pendingGestures: GestureEvent[] = [];

    for (let s = 0; s < 2; s++) {
      const assigned = newSlotAssignment[s];
      const existingSlot = this.slots[s];

      if (assigned) {
        if (!existingSlot) {
          this.emitHandDetected(s);
        }

        const { event, gestureTransitions } = this.computeHandState(
          assigned.landmarks,
          s,
          assigned.handedness,
          timestamp,
          assigned.worldLandmarks
        );
        slotEvents[s] = event;
        motionEvents.push(event);
        if (gestureTransitions.length > 0) {
          pendingGestures.push(...gestureTransitions);
        }
      } else if (existingSlot) {
        pendingGestures.push(...this.collectSlotEndGestures(existingSlot, s, timestamp));
        this.slots[s] = null;
        this.emitHandLost(s);
      }
    }

    const bothThumbDown = Boolean(
      this.slots[0]?.poses['thumb-down'].isActive && this.slots[1]?.poses['thumb-down'].isActive
    );
    const hold = this.dualThumbDownHold;
    if (bothThumbDown) {
      hold.releaseFrames = 0;
      if (hold.startTimestamp === null) {
        hold.startTimestamp = timestamp;
      }
      const elapsed = Math.max(0, timestamp - hold.startTimestamp);
      const holdMs = this.options.dualThumbDownHoldMs;
      hold.progress = holdMs > 0 ? Math.min(1, elapsed / holdMs) : 1;

      if (!hold.isTriggered && elapsed >= holdMs) {
        hold.isTriggered = true;
        pendingGestures.push({
          gesture: 'dual-thumb-down',
          phase: 'start',
          handIndex: -1,
          handedness: 'Unknown',
          timestamp,
        });
      }
    } else if (hold.startTimestamp !== null || hold.isTriggered) {
      hold.releaseFrames += 1;
      if (hold.releaseFrames >= this.options.poseReleaseFrames) {
        const endEvent = this.resetDualThumbDown(timestamp);
        if (endEvent) {
          pendingGestures.push(endEvent);
        }
      }
    }

    const dualPinchEvent = this.evaluateDualPinch(
      newSlotAssignment[0]?.landmarks ?? null,
      newSlotAssignment[1]?.landmarks ?? null,
      slotEvents[0],
      slotEvents[1],
      timestamp
    );

    const dualActive = this.isDualPinchActive;
    for (const event of motionEvents) {
      event.isDualPinchActive = dualActive;
      this.emitMotion(event);
    }

    for (const gesture of pendingGestures) {
      this.emitGesture(gesture);
    }

    if (dualPinchEvent) {
      this.emitDualPinch(dualPinchEvent);
    }

    return motionEvents;
  }

  private evaluateDualPinch(
    landmarks0: Point2D[] | null,
    landmarks1: Point2D[] | null,
    event0: MotionEvent | null,
    event1: MotionEvent | null,
    timestamp: number
  ): DualPinchEvent | null {
    const bothPinching = Boolean(
      landmarks0 && landmarks1 && event0?.isPinching && event1?.isPinching
    );

    if (!bothPinching) {
      return this.buildEndDualPinch(timestamp);
    }

    const p0 = MotionAnalyzer.getPinchCenter(landmarks0!);
    const p1 = MotionAnalyzer.getPinchCenter(landmarks1!);
    if (!p0 || !p1) {
      return this.buildEndDualPinch(timestamp);
    }

    const ar = this.options.aspectRatio;
    const rawDist = distance(p0, p1, ar);
    const palm0 = MotionAnalyzer.getPalmSize(landmarks0!, ar, false);
    const palm1 = MotionAnalyzer.getPalmSize(landmarks1!, ar, false);
    const avgPalm = (palm0 + palm1) / 2;
    const normalizedDistance = avgPalm > 1e-6 ? rawDist / avgPalm : rawDist;
    const isJoined = normalizedDistance < this.options.dualPinchJoinRatio;

    // Bornes [left, right] corrigées miroir (0 = gauche écran, 1 = droite écran)
    const visualX0 = Math.max(0, Math.min(1, 1 - p0.x));
    const visualX1 = Math.max(0, Math.min(1, 1 - p1.x));
    const selectionBounds: [number, number] = [
      Math.min(visualX0, visualX1),
      Math.max(visualX0, visualX1),
    ];

    if (!this.dualPinchState) {
      this.dualPinchState = {
        startNormalizedDistance: normalizedDistance,
        prevNormalizedDistance: normalizedDistance,
        lastNormalizedDistance: normalizedDistance,
        lastRawDistance: rawDist,
        lastSelectionBounds: selectionBounds,
        lastIsJoined: isJoined,
        hasJoined: isJoined,
      };

      const startEvent: DualPinchEvent = {
        phase: 'start',
        direction: 'IMMOBILE',
        distance: rawDist,
        normalizedDistance,
        delta: 0,
        wheelDelta: 0,
        totalDelta: 0,
        scale: 1,
        isJoined,
        hasJoined: isJoined,
        endedJoined: false,
        selectionBounds,
        pinchPoints: [p0, p1],
        timestamp,
      };
      this.lastDualPinchEvent = startEvent;
      return startEvent;
    }

    if (isJoined) {
      this.dualPinchState.hasJoined = true;
    }

    const rawDelta = normalizedDistance - this.dualPinchState.prevNormalizedDistance;
    let delta = 0;
    let wheelDelta = 0;
    let direction: DualPinchDirection = 'IMMOBILE';

    if (Math.abs(rawDelta) >= this.options.dualPinchDeadzone) {
      delta = rawDelta;
      wheelDelta = rawDelta * this.options.dualPinchWheelSensitivity;
      direction = rawDelta > 0 ? 'ÉCARTEMENT' : 'RAPPROCHEMENT';
      this.dualPinchState.prevNormalizedDistance = normalizedDistance;
    }

    this.dualPinchState.lastNormalizedDistance = normalizedDistance;
    this.dualPinchState.lastRawDistance = rawDist;
    this.dualPinchState.lastSelectionBounds = selectionBounds;
    this.dualPinchState.lastIsJoined = isJoined;

    const totalDelta = normalizedDistance - this.dualPinchState.startNormalizedDistance;
    const scale =
      this.dualPinchState.startNormalizedDistance > 1e-6
        ? normalizedDistance / this.dualPinchState.startNormalizedDistance
        : 1;

    const moveEvent: DualPinchEvent = {
      phase: 'move',
      direction,
      distance: rawDist,
      normalizedDistance,
      delta,
      wheelDelta,
      totalDelta,
      scale,
      isJoined,
      hasJoined: this.dualPinchState.hasJoined,
      endedJoined: false,
      selectionBounds,
      pinchPoints: [p0, p1],
      timestamp,
    };
    this.lastDualPinchEvent = moveEvent;
    return moveEvent;
  }

  private buildEndDualPinch(timestamp: number): DualPinchEvent | null {
    if (!this.dualPinchState) return null;
    const {
      startNormalizedDistance,
      lastNormalizedDistance,
      lastRawDistance,
      lastSelectionBounds,
      lastIsJoined,
      hasJoined,
    } = this.dualPinchState;
    this.dualPinchState = null;
    this.lastDualPinchEvent = null;

    return {
      phase: 'end',
      direction: 'IMMOBILE',
      distance: lastRawDistance,
      normalizedDistance: lastNormalizedDistance,
      delta: 0,
      wheelDelta: 0,
      totalDelta: lastNormalizedDistance - startNormalizedDistance,
      scale:
        startNormalizedDistance > 1e-6 ? lastNormalizedDistance / startNormalizedDistance : 1,
      isJoined: false,
      hasJoined,
      endedJoined: lastIsJoined,
      selectionBounds: lastIsJoined ? null : lastSelectionBounds,
      pinchPoints: null,
      timestamp,
    };
  }

  private emitDualPinch(event: DualPinchEvent): void {
    for (const listener of this.dualPinchListeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('[MotionAnalyzer] Erreur dans le listener dualPinch:', err);
      }
    }
  }

  private emitGesture(event: GestureEvent): void {
    for (const listener of this.gestureListeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('[MotionAnalyzer] Erreur dans le listener gesture:', err);
      }
    }
  }

  private emitMotion(event: MotionEvent): void {
    for (const listener of this.motionListeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('[MotionAnalyzer] Erreur dans le listener de mouvement:', err);
      }
    }
  }

  private emitHandDetected(handIndex: number): void {
    for (const listener of this.handDetectedListeners) {
      try {
        listener(handIndex);
      } catch (err) {
        console.error('[MotionAnalyzer] Erreur dans le listener handDetected:', err);
      }
    }
  }

  private emitHandLost(handIndex: number): void {
    for (const listener of this.handLostListeners) {
      try {
        listener(handIndex);
      } catch (err) {
        console.error('[MotionAnalyzer] Erreur dans le listener handLost:', err);
      }
    }
  }
}
