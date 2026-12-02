---
id: TASK-21
title: Guardar os dados das fotos no InfluxDB
status: Done
assignee:
  - '@davidson'
created_date: '2026-11-28T13:00:01Z'
updated_date: '2026-12-02T15:49:52Z'
labels: []
dependencies:
  - TASK-6
type: enhancement
ordinal: 21000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
O professor definiu que os dados das fotos (horário de captura, referência ao original no SeaweedFS e resultados do YOLO e do Tesseract) devem ficar no InfluxDB, não no PostgreSQL `photo-db` criado na TASK-6. Também não há mais VPS: no dia da apresentação o sensor grava as leituras no nosso próprio contêiner `influxdb`. O mesmo InfluxDB passa a ter dois buckets, `horticultura` (leituras) e `fotos` (dados das fotos), com tokens separados. Como o InfluxDB não tem ID autoincremental, o grupo decidiu identificar cada foto por um UUID em texto.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Cada foto enviada é gravada no bucket `fotos` do InfluxDB com o horário de captura como timestamp, a referência ao original no SeaweedFS e os resultados do YOLO e do Tesseract.
- [x] #2 O serviço de dados usa um token que só lê `horticultura` e outro que lê e grava `fotos`.
- [x] #3 O serviço `photo-db`, seu volume, o SQL de inicialização e as dependências de PostgreSQL do serviço de dados foram removidos do compose, do código e do README.
- [x] #4 As rotas e as respostas da API continuam iguais, exceto o `id` da foto, que passa a ser um UUID em texto; a tela, o Nginx e a coleção do Bruno aceitam esse formato.
- [x] #5 O README não tem mais a seção nem as variáveis de troca para a VPS do professor.
- [x] #6 Os testes do data-service e do vision-service e a coleção do Bruno passam com a stack local.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Trocar o repositório Drizzle/PostgreSQL de photoMetadata.ts por um baseado em @influxdata/influxdb-client (measurement photos, tag id = UUID, timestamp = capturedAt, campos string com JSON dos resultados).
2. Gerar o UUID no envio; tratar recusas do InfluxDB (4xx) apagando o original e preservando-o em falhas incertas; recusar capturas fora do intervalo aceito pelo InfluxDB.
3. Validar IDs UUID na rota do original e na comparação; remover drizzle-orm e postgres.
4. Compose sem photo-db, INFLUX_HOST/ORG fixos, INFLUX_PHOTOS_TOKEN; seed cria o bucket fotos; .env.example sem VPS.
5. Ajustar Nginx, tela (rótulos Foto N), Bruno, README e diagramas.
6. Rodar testes do data-service, vision-service e Bruno com a stack local.

7. Ler o token das fotos só no primeiro uso, para o serviço de dados subir antes de o token ser criado.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Repositório das fotos em data-service/src/photoMetadata.ts: grava por POST /api/v2/write (precisão ns, timeout de 10 s) e consulta com Flux. Recusas 400/401/403/404/413/422 do InfluxDB apagam o original; timeout, 5xx e falha de rede o preservam (504 no timeout, 502 nos demais). Capturas fora de 1678–2261 recebem 400 antes de gravar o original.
O token das fotos é lido no primeiro uso (como as credenciais de leitura do SeaweedFS), porque os tokens só podem ser criados depois que o InfluxDB sobe. INFLUX_HOST e INFLUX_ORG ficaram fixos no compose.
A tela numera as fotos pela ordem de captura no período (Foto 1, 2…), pois o UUID é longo.
Verificação: 11 testes do data-service (inclui novo teste do repositório), 8 do vision-service e 16/16 do Bruno CLI 4.3.0, rodado duas vezes. Duas fotos com o mesmo horário ficaram como pontos distintos no bucket fotos. Permissões conferidas na API: INFLUX_TOKEN lê horticultura (200), não lê fotos (404) e não grava em nenhum (403); INFLUX_PHOTOS_TOKEN lê fotos (200) e não lê horticultura (404) nem grava nele (403). Duas fotos reais do ensaio (com detecção e sem detecção) passaram pela consulta, pela comparação e pela tela no navegador, com os originais carregados. Diagramas regenerados com plantuml/plantuml:1.2025.4.

Atualização (TASK-23): o simulador passou a usar um terceiro token (SIMULATOR_TOKEN, só escrita em horticultura); "dois tokens" vale para o serviço de dados.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Os dados das fotos (horário de captura, referência ao original no SeaweedFS e resultados do YOLO e do Tesseract) saíram do PostgreSQL photo-db e passaram para o bucket fotos do mesmo InfluxDB das leituras, conforme definido pelo professor. Cada foto é um ponto da measurement photos com timestamp igual à captura e tag id com um UUID, que passou a ser o ID da API. Rotas e respostas continuam iguais, exceto o id, agora em texto.
O photo-db, o init.sql, as dependências drizzle-orm e postgres do serviço de dados e as variáveis da VPS foram removidos. O serviço de dados usa dois tokens: INFLUX_TOKEN (só lê horticultura) e INFLUX_PHOTOS_TOKEN (lê e grava fotos). README, .env.example, seed do InfluxDB, Nginx, tela, Bruno e diagramas foram atualizados.
Testes: 11 do data-service, 8 do vision-service e 16/16 do Bruno passaram na stack local.
Pendências fora do escopo: volumes antigos do InfluxDB precisam criar o bucket fotos (comando no README); o guia técnico em PDF (output/pdf) e o critério 2 da TASK-15 ainda citam PostgreSQL ou a VPS.
<!-- SECTION:FINAL_SUMMARY:END -->
