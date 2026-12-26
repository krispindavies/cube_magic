const MAX_EDGE = 512;
const QUALITY = 0.9;

/** Shrinks an image file chosen by the user, so that uploads are small whatever they choose. */
export async function shrinkImage(file: Blob): Promise<ArrayBuffer> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("That file is not an image this browser can read");
  });
  const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  // Browsers that cannot write WebP use PNG instead. Both keep transparency.
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", QUALITY));
  if (blob === null) {
    throw new Error("That image could not be prepared for upload");
  }
  return blob.arrayBuffer();
}
