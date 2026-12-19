import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { pointerToWheelPercent, type WheelPoint } from "@/features/builder/colorComposerGeometry";
import {
  DIAL_CENTER,
  MAJOR_TICK_STEP_DEG,
  MINOR_TICK_STEP_DEG,
  computeDialDetent,
} from "@/features/builder/hueOrbDial";
import styles from "./HueOrb.module.css";

const KEY_ENGAGE_MS = 450;

export type HueOrbProps = {
  hueAngle: number;
  chroma: number;
  isDragging: boolean;
  ariaLabel: string;
  ariaValueText: string;
  seatClassName?: string;
  fieldClassName?: string;
  onDragStart: (point: WheelPoint) => void;
  onDragMove: (point: WheelPoint) => void;
  onDragEnd: (point: WheelPoint) => void;
  onDragCancel: () => void;
  onStepHue: (deltaDegrees: number) => void;
  onStepRadius: (deltaRadius: number) => void;
  onCommit: () => void;
};

const joinClasses = (...parts: Array<string | false | undefined>) =>
  parts.filter(Boolean).join(" ");

export function HueOrb({
  hueAngle,
  chroma,
  isDragging,
  ariaLabel,
  ariaValueText,
  seatClassName,
  fieldClassName,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onStepHue,
  onStepRadius,
  onCommit,
}: HueOrbProps) {
  const activePointerIdRef = useRef<number | null>(null);
  const fieldRectRef = useRef<DOMRect | null>(null);
  const pendingPointRef = useRef<WheelPoint | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const keyEngageTimerRef = useRef<number | null>(null);
  const [isKeyEngaged, setIsKeyEngaged] = useState(false);

  const cancelScheduledMove = () => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    pendingPointRef.current = null;
  };

  const pulseKeyEngage = () => {
    setIsKeyEngaged(true);
    if (typeof window === "undefined") return;
    if (keyEngageTimerRef.current !== null) {
      window.clearTimeout(keyEngageTimerRef.current);
    }
    keyEngageTimerRef.current = window.setTimeout(() => {
      setIsKeyEngaged(false);
      keyEngageTimerRef.current = null;
    }, KEY_ENGAGE_MS);
  };

  useEffect(
    () => () => {
      cancelScheduledMove();
      if (keyEngageTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(keyEngageTimerRef.current);
        keyEngageTimerRef.current = null;
      }
    },
    [],
  );

  const readPoint = (event: PointerEvent<HTMLDivElement>): WheelPoint => {
    const rect = fieldRectRef.current ?? event.currentTarget.getBoundingClientRect();
    return pointerToWheelPercent(
      event.clientX,
      event.clientY,
      rect.left,
      rect.top,
      rect.width,
      rect.height,
    );
  };

  const scheduleMove = (point: WheelPoint) => {
    pendingPointRef.current = point;
    if (animationFrameRef.current !== null) return;
    animationFrameRef.current = window.requestAnimationFrame(() => {
      animationFrameRef.current = null;
      const nextPoint = pendingPointRef.current;
      pendingPointRef.current = null;
      if (nextPoint) {
        onDragMove(nextPoint);
      }
    });
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = event.pointerId;
    fieldRectRef.current = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    onDragStart(readPoint(event));
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    scheduleMove(readPoint(event));
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelScheduledMove();
    const point = readPoint(event);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointerIdRef.current = null;
    fieldRectRef.current = null;
    onDragEnd(point);
  };

  const handlePointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelScheduledMove();
    activePointerIdRef.current = null;
    fieldRectRef.current = null;
    onDragCancel();
  };

  const handleLostPointerCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelScheduledMove();
    activePointerIdRef.current = null;
    fieldRectRef.current = null;
    onDragCancel();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const hueStep = event.shiftKey ? MAJOR_TICK_STEP_DEG : MINOR_TICK_STEP_DEG;
    const radiusStep = event.shiftKey ? 0.12 : 0.04;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      pulseKeyEngage();
      onStepHue(event.key === "ArrowRight" ? hueStep : -hueStep);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      pulseKeyEngage();
      onStepRadius(event.key === "ArrowUp" ? radiusStep : -radiusStep);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onCommit();
    }
  };

  const isEngaged = isDragging || isKeyEngaged;
  const detent = computeDialDetent(hueAngle, chroma, isEngaged);

  return (
    <div
      className={joinClasses(styles["hue-orb-seat"], seatClassName)}
      data-dial-engaged={isEngaged ? "true" : "false"}
      data-major-detent={detent.isMajorDetent ? "true" : "false"}
    >
      <svg
        className={joinClasses(styles["hue-orb-dial"], isEngaged && styles["hue-orb-dial-engaged"])}
        aria-hidden="true"
        width="112"
        height="112"
        viewBox="0 0 112 112"
      >
        <circle
          className={styles["hue-orb-ticks-minor"]}
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r="53"
          fill="none"
          strokeWidth="3"
          strokeDasharray="0.8 3.825"
          transform={`rotate(-90.43 ${DIAL_CENTER} ${DIAL_CENTER})`}
        />
        <circle
          className={styles["hue-orb-ticks-major"]}
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r="53"
          fill="none"
          strokeWidth="6"
          strokeDasharray="1.2 12.675"
          transform={`rotate(-90.65 ${DIAL_CENTER} ${DIAL_CENTER})`}
        />
        <g
          className={joinClasses(
            styles["hue-orb-tick-cluster"],
            isEngaged && styles["hue-orb-tick-cluster-engaged"],
          )}
        >
          {detent.illuminatedTicks.map((tick) => (
            <line
              key={tick.offset}
              data-tick-angle={tick.angle}
              data-tick-tier={tick.tier}
              data-tick-kind={tick.isMajor ? "major" : "minor"}
              className={joinClasses(
                styles["hue-orb-tick"],
                styles[`hue-orb-tick-${tick.tier}`],
                tick.isMajor && styles["hue-orb-tick-major"],
                isEngaged && tick.offset === 0 && tick.isMajor && styles["hue-orb-tick-detent"],
              )}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              strokeWidth={tick.strokeWidth}
              strokeLinecap="round"
            />
          ))}
        </g>
        {detent.showNeedle ? (
          <line
            className={joinClasses(
              styles["hue-orb-needle"],
              isEngaged && styles["hue-orb-needle-engaged"],
              isEngaged && detent.isMajorDetent && styles["hue-orb-needle-detent"],
            )}
            x1={detent.needle.x1}
            y1={detent.needle.y1}
            x2={detent.needle.x2}
            y2={detent.needle.y2}
            strokeWidth={detent.needle.strokeWidth}
            strokeLinecap="round"
          />
        ) : null}
      </svg>
      <div
        className={joinClasses(
          styles["color-field"],
          isDragging && styles["color-field-dragging"],
          fieldClassName,
        )}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(detent.normalizedHue)}
        aria-valuetext={ariaValueText}
        data-active-tick={String(detent.activeTick)}
        data-active-tick-kind={detent.isMajorDetent ? "major" : "minor"}
        data-dragging={isDragging ? "true" : "false"}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
