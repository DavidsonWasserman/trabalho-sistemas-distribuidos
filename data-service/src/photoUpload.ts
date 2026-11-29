import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { getAuthenticatedProfile } from "./authentication";
import { dependencyError, HttpError } from "./httpError";
import { InvalidPhotoError, readCapturedAt } from "./photoCapture";
import { InfluxWriteError, isStorableCaptureTime, type PhotoMetadata } from "./photoMetadata";

const MAX_JPEG_BYTES = 10 * 1024 * 1024;
const BUCKET = "fotos";
type Analysis = Pick<PhotoMetadata, "yoloResult" | "tesseractResult">;

export interface UploadDependencies {
  authUrl: string;
  visionUrl: string;
  putOriginal: (bucket: string, key: string, jpeg: Buffer) => Promise<void>;
  deleteOriginal: (bucket: string, key: string) => Promise<void>;
  insertPhotoMetadata: (input: PhotoMetadata) => Promise<void>;
}

async function readJpeg(req: IncomingMessage): Promise<Buffer<ArrayBuffer>> {
  const mediaType = req.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  const encoding = req.headers["content-encoding"]?.trim().toLowerCase();
  if (mediaType !== "image/jpeg" || (encoding && encoding !== "identity")) {
    throw new HttpError(415, "Envie o JPEG original com Content-Type: image/jpeg.");
  }
  const tooLarge = new HttpError(413, "O JPEG excede o limite de 10 MiB.");
  if (Number(req.headers["content-length"]) > MAX_JPEG_BYTES) {
    throw tooLarge;
  }

  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_JPEG_BYTES) {
      throw tooLarge;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

function hasFields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDetection(value: unknown): value is { className: string; confidence: number; bbox: number[] } {
  return hasFields(value)
    && typeof value.className === "string"
    && typeof value.confidence === "number"
    && Number.isFinite(value.confidence)
    && Array.isArray(value.bbox)
    && value.bbox.length === 4
    && value.bbox.every(Number.isFinite);
}

async function analyze(jpeg: Buffer<ArrayBuffer>, visionUrl: string): Promise<Analysis> {
  try {
    const response = await fetch(new URL("/analyze", visionUrl), {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: jpeg,
      redirect: "error",
      signal: AbortSignal.timeout(125_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 400) {
        throw new InvalidPhotoError("O corpo da requisição deve conter um JPEG válido.");
      }
      throw new Error("Falha do analisador.");
    }

    const result: unknown = await response.json();
    if (!hasFields(result) || !Array.isArray(result.yoloResult) || !result.yoloResult.every(isDetection)) {
      throw new Error("Resultado YOLO inválido.");
    }
    const { yoloResult, tesseractResult } = result;
    if (yoloResult.length === 0 && tesseractResult === null) {
      return { yoloResult, tesseractResult };
    }
    if (yoloResult.length > 0 && hasFields(tesseractResult) && typeof tesseractResult.text === "string") {
      return { yoloResult, tesseractResult: { text: tesseractResult.text } };
    }
    throw new Error("Resultado OCR inválido.");
  } catch (error) {
    if (error instanceof InvalidPhotoError) {
      throw error;
    }
    throw dependencyError("o serviço de visão", error);
  }
}

async function discardOriginal(deps: UploadDependencies, key: string): Promise<void> {
  try {
    await deps.deleteOriginal(BUCKET, key);
  } catch {
    console.error("Falha ao remover o original após envio malsucedido:", key);
  }
}

export async function uploadPhoto(req: IncomingMessage, deps: UploadDependencies): Promise<PhotoMetadata> {
  const profile = await getAuthenticatedProfile(req.headers.authorization, deps.authUrl);
  if (!profile.isAdmin) {
    throw new HttpError(403, "Somente administradores podem enviar fotos.");
  }
  const jpeg = await readJpeg(req);
  const capturedAt = await readCapturedAt(jpeg);
  if (!isStorableCaptureTime(capturedAt)) {
    throw new InvalidPhotoError("A data de captura no EXIF deve estar entre 1678 e 2261.");
  }
  const id = randomUUID();
  const originalKey = `${capturedAt.toISOString()}-${id}.jpg`;

  try {
    await deps.putOriginal(BUCKET, originalKey, jpeg);
  } catch (error) {
    console.error("Falha ao guardar o original:", originalKey);
    throw dependencyError("o SeaweedFS", error);
  }

  let analysis: Analysis;
  try {
    analysis = await analyze(jpeg, deps.visionUrl);
  } catch (error) {
    await discardOriginal(deps, originalKey);
    throw error;
  }

  const record = { id, capturedAt, originalBucket: BUCKET, originalKey, ...analysis };
  try {
    await deps.insertPhotoMetadata(record);
  } catch (error) {
    // Só apagar quando a resposta do InfluxDB comprova que a gravação foi recusada.
    if (error instanceof InfluxWriteError && [400, 401, 403, 404, 413, 422].includes(error.status)) {
      await discardOriginal(deps, originalKey);
    } else {
      console.error("Resultado da gravação no InfluxDB incerto. Original preservado:", originalKey);
    }
    throw dependencyError("o InfluxDB", error);
  }
  return record;
}
