const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { test } = require("node:test");
const { createPhotoMetadataRepository, InfluxWriteError } = require("../dist/photoMetadata");

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("grava a foto no bucket fotos com o horário de captura e informa recusas", async (t) => {
  const requests = [];
  let status = 204;
  const url = await listen(t, createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ url: req.url, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() });
    res.statusCode = status;
    res.end();
  }));
  const repository = createPhotoMetadataRepository({ url, org: "horticultura-local", token: () => "fotos-token" });
  const photo = {
    id: "0d4f0c1e-3c55-4d6b-9a1e-2f7b9c8d1a01",
    capturedAt: new Date("2026-11-17T12:30:00.000Z"),
    originalBucket: "fotos",
    originalKey: "2026-11-17T12:30:00.000Z-0d4f0c1e-3c55-4d6b-9a1e-2f7b9c8d1a01.jpg",
    yoloResult: [{ className: "potted plant", confidence: 0.9, bbox: [0, 0, 4, 4] }],
    tesseractResult: null,
  };

  await repository.insertPhotoMetadata(photo);
  await repository.insertPhotoMetadata({ ...photo, tesseractResult: { text: "Manjericão" } });
  assert.equal(requests[0].url, "/api/v2/write?org=horticultura-local&bucket=fotos&precision=ns");
  assert.equal(requests[0].authorization, "Token fotos-token");
  assert.equal(requests[0].body, `photos,id=${photo.id} originalBucket="fotos",originalKey="${photo.originalKey}",`
    + `yoloResult="[{\\"className\\":\\"potted plant\\",\\"confidence\\":0.9,\\"bbox\\":[0,0,4,4]}]" 1794918600000000000`);
  assert.match(requests[1].body, /,tesseractResult="{\\"text\\":\\"Manjericão\\"}",yoloResult=/);

  status = 404;
  await assert.rejects(repository.insertPhotoMetadata(photo), (error) => error instanceof InfluxWriteError && error.status === 404);
});
