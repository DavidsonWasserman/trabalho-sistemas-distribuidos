import { InfluxDB, Point, flux, fluxDateTime } from "@influxdata/influxdb-client";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type AnalysisResult = Exclude<JsonValue, null>;

export interface PhotoMetadata {
  id: string;
  capturedAt: Date;
  originalBucket: string;
  originalKey: string;
  yoloResult: AnalysisResult;
  tesseractResult: AnalysisResult | null;
}

export interface PhotoMetadataConfig {
  url: string;
  org: string;
  // Lido a cada uso, para o serviço subir antes de o token ser criado.
  token: () => string;
}

const BUCKET = "fotos";
const MEASUREMENT = "photos";
// Intervalo representável pelos timestamps do InfluxDB, arredondado para anos inteiros.
const EARLIEST_CAPTURE = new Date("1678-01-01T00:00:00Z");
const LATEST_CAPTURE = new Date("2262-01-01T00:00:00Z");
const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isPhotoId(value: string): boolean {
  return PHOTO_ID.test(value);
}

export function isStorableCaptureTime(capturedAt: Date): boolean {
  return capturedAt >= EARLIEST_CAPTURE && capturedAt < LATEST_CAPTURE;
}

export class InfluxWriteError extends Error {
  constructor(readonly status: number) {
    super(`O InfluxDB recusou a gravação (HTTP ${status}).`);
  }
}

function parseResult(value: unknown): AnalysisResult | null {
  // Campos ausentes chegam como undefined ou texto vazio, conforme a tabela.
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error("O InfluxDB retornou um resultado de análise inválido.");
  }
  return JSON.parse(value) as AnalysisResult;
}

function requiredText(value: unknown): string {
  if (typeof value !== "string" || value === "") {
    throw new Error("O InfluxDB retornou uma foto incompleta.");
  }
  return value;
}

export function createPhotoMetadataRepository(config: PhotoMetadataConfig) {
  const queryApi = () => new InfluxDB({ url: config.url, token: config.token() }).getQueryApi(config.org);
  const writeUrl = new URL("/api/v2/write", config.url);
  writeUrl.search = new URLSearchParams({ org: config.org, bucket: BUCKET, precision: "ns" }).toString();

  return {
    async insertPhotoMetadata(input: PhotoMetadata): Promise<void> {
      const point = new Point(MEASUREMENT)
        .tag("id", input.id)
        .stringField("originalBucket", input.originalBucket)
        .stringField("originalKey", input.originalKey)
        .stringField("yoloResult", JSON.stringify(input.yoloResult))
        .timestamp(input.capturedAt);
      if (input.tesseractResult !== null) {
        point.stringField("tesseractResult", JSON.stringify(input.tesseractResult));
      }

      const response = await fetch(writeUrl, {
        method: "POST",
        headers: { authorization: `Token ${config.token()}`, "content-type": "text/plain; charset=utf-8" },
        body: point.toLineProtocol(),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();
      if (!response.ok) {
        throw new InfluxWriteError(response.status);
      }
    },

    async findPhotoOriginal(id: string) {
      const query = flux`
        from(bucket: ${BUCKET})
          |> range(start: ${fluxDateTime(EARLIEST_CAPTURE.toISOString())}, stop: ${fluxDateTime(LATEST_CAPTURE.toISOString())})
          |> filter(fn: (r) => r._measurement == ${MEASUREMENT} and r.id == ${id})
          |> filter(fn: (r) => r._field == "originalBucket" or r._field == "originalKey")
          |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
      `;
      const [original] = await queryApi().collectRows(query, (values, tableMeta) => {
        const row = tableMeta.toObject(values);
        return { bucket: requiredText(row.originalBucket), key: requiredText(row.originalKey) };
      });
      return original;
    },

    async listPhotoMetadata(start: Date, end: Date): Promise<PhotoMetadata[]> {
      const startTime = start.getTime();
      const endTime = end.getTime();
      if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime >= endTime) {
        throw new RangeError("Informe datas válidas com início anterior ao fim.");
      }

      const query = flux`
        from(bucket: ${BUCKET})
          |> range(start: ${fluxDateTime(start.toISOString())}, stop: ${fluxDateTime(end.toISOString())})
          |> filter(fn: (r) => r._measurement == ${MEASUREMENT})
          |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
          |> group()
          |> sort(columns: ["_time", "id"])
      `;
      return queryApi().collectRows(query, (values, tableMeta) => {
        const row = tableMeta.toObject(values);
        const yoloResult = parseResult(row.yoloResult);
        if (yoloResult === null) {
          throw new Error("O InfluxDB retornou uma foto sem resultado do YOLO.");
        }
        return {
          id: requiredText(row.id),
          capturedAt: new Date(requiredText(row._time)),
          originalBucket: requiredText(row.originalBucket),
          originalKey: requiredText(row.originalKey),
          yoloResult,
          tesseractResult: parseResult(row.tesseractResult),
        };
      });
    },
  };
}
