/** Camera movement requested by the held keys. Each value is -1, 0, or 1. */
export interface KeyboardInput {
  readonly forward: number;
  readonly right: number;
  /** Positive turns the view to the right. */
  readonly turn: number;
}

const PAN_SPEED = 0.9;

export function readKeyboard(heldCodes: ReadonlySet<string>): KeyboardInput {
  const held = (...codes: string[]) => (codes.some((code) => heldCodes.has(code)) ? 1 : 0);
  return {
    forward: held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown"),
    right: held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft"),
    turn: held("KeyE") - held("KeyQ"),
  };
}

/**
 * Horizontal pan in feet for one frame. The direction is relative to the view, given as the
 * horizontal vector from the camera to its target. Speed grows with distance, so that panning
 * feels the same at any zoom.
 */
export function panOffset(
  input: KeyboardInput,
  viewX: number,
  viewY: number,
  distance: number,
  seconds: number,
): readonly [x: number, y: number] {
  const viewLength = Math.hypot(viewX, viewY);
  const inputLength = Math.hypot(input.forward, input.right);
  if (viewLength === 0 || inputLength === 0) {
    return [0, 0];
  }
  const forwardX = viewX / viewLength;
  const forwardY = viewY / viewLength;
  const step = (PAN_SPEED * distance * seconds) / inputLength;
  return [
    (forwardX * input.forward + forwardY * input.right) * step,
    (forwardY * input.forward - forwardX * input.right) * step,
  ];
}
