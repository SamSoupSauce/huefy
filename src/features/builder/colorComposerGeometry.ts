import { clampPercent } from "@/shared/domain/colorEngine";

export type WheelPoint = { x: number; y: number };
export type PolarPoint = { angle: number; radius: number };

export const clampToWheel = (rawX: number, rawY: number): WheelPoint => {
  const dx = rawX - 50;
  const dy = rawY - 50;
  const r = Math.sqrt(dx * dx + dy * dy);
  if (r <= 50) {
    return { x: clampPercent(rawX), y: clampPercent(rawY) };
  }
  const scale = 50 / r;
  return {
    x: clampPercent(50 + dx * scale),
    y: clampPercent(50 + dy * scale),
  };
};

export const polarFromPoint = (px: number, py: number): PolarPoint => {
  const dx = px - 50;
  const dy = py - 50;
  const radius = Math.min(50, Math.sqrt(dx * dx + dy * dy)) / 50;
  let angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (angle < 0) angle += 360;
  return { angle, radius };
};

export const pointerToWheelPercent = (
  clientX: number,
  clientY: number,
  rectLeft: number,
  rectTop: number,
  rectWidth: number,
  rectHeight: number,
): WheelPoint => ({
  x: Math.round(((clientX - rectLeft) / rectWidth) * 100),
  y: Math.round(((clientY - rectTop) / rectHeight) * 100),
});
