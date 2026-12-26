const ANSWER_TIMEOUT_MS = 3000;

/** The part of the browser's WebGPU interface that is needed to check for support. */
export interface AdapterSource {
  requestAdapter(): Promise<unknown>;
}

/**
 * Whether WebGPU can be used. Browsers occasionally never answer, which would otherwise leave the
 * page waiting forever, so no answer counts as no.
 */
export async function canUseWebGpu(
  gpu: AdapterSource | undefined,
  timeoutMs: number = ANSWER_TIMEOUT_MS,
): Promise<boolean> {
  if (gpu === undefined) {
    return false;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const adapter = await Promise.race([gpu.requestAdapter(), timeout]);
    return adapter !== null && adapter !== undefined;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
