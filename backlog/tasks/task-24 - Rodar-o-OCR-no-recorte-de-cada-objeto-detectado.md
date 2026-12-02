---
id: TASK-24
title: Rodar o OCR no recorte de cada objeto detectado
status: Done
assignee:
  - '@davidson'
created_date: '2026-12-02T15:06:20Z'
updated_date: '2026-12-02T15:49:51Z'
labels:
  - vision
dependencies: []
type: enhancement
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
O Tesseract não lê o texto das fotos reais com a foto inteira: o fundo estampado confunde a segmentação. Recortando só a região da caneca ele lê. O vision-service deve rodar o OCR no recorte do bbox de cada objeto, mantendo o formato tesseractResult.text.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Para cada objeto do YOLO o OCR roda no recorte do bbox com margem de 10% por lado, limitada às bordas, em tons de cinza
- [x] #2 Os textos dos recortes são juntos em tesseractResult.text; sem objeto detectado o OCR não roda e tesseractResult segue null
- [x] #3 Testes do vision-service atualizados e passando no contêiner
- [x] #4 Fotos de fotos-demo enviadas como administrador mostram o texto lido
- [x] #5 Relatório atualizado na frase sobre o OCR
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Função de recorte (margem 10%, tons de cinza) em analysis.py e uso em app.py
2. Atualizar testes e rodar no contêiner
3. Reconstruir vision-service e enviar as fotos demo
4. Atualizar relatório
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Recorte em analysis.crop_for_ocr (margem 10%, limitada às bordas, tons de cinza); app.py roda o OCR por detecção e junta os textos não vazios com quebra de linha. 9 testes OK no contêiner. Fotos demo como admin: caneca_mae -> cup 0.89, texto 'para uso |& exclusivo de uma SUPER MA'; caneca_tudo -> cup 0.97, texto vazio; caneca_texto1 e caneca_texto2 -> YOLO não detectou nada (OCR não roda, null).

Troca yolov8n.pt -> yolov8s.pt (analysis.py, Dockerfile; mesma release v8.3.0), conf mantida em 0.25. 9 testes OK no contêiner. Imagem Docker 2.72GB -> 2.75GB.
Comparação (3 execuções, melhor tempo de /analyze dentro do contêiner):
- caneca_mae: n cup 0.89 / texto parcial, 2.96s; s cup 0.72 (+cup 0.26) / texto parcial, 3.20s
- caneca_texto1: n nada, 0.46s; s nada, 0.62s (também nada com conf=0.15)
- caneca_texto2: n nada, 0.48s; s cup 0.37 / texto ruidoso, 3.57s
- caneca_tudo: n cup 0.97 / vazio, 2.39s; s cup 0.97 (+cup 0.26) / vazio, 3.51s
Fotos reenviadas como admin (4x HTTP 201). Relatório e README atualizados; manual_apresentacao.md ainda cita yolov8n (linha 160).

conf=0.30 (analysis.py): duplicatas cup 0.26 sumiram em caneca_mae e caneca_tudo; texto2 segue detectada (cup 0.37); texto da caneca_mae igual. Mantido 0.30.
- caneca_mae: cup 0.72 / "para uso |\nexclusivo\nde uma\n\ny"
- caneca_texto1: nada
- caneca_texto2: cup 0.37 / texto ruidoso
- caneca_tudo: cup 0.97 / vazio
Limitação conhecida: caneca_texto1 não é detectada pelo modelo pré-treinado (ângulo/enquadramento), nem com conf=0.15. Registrada no relatório; manual_apresentacao.md atualizado para YOLOv8s. 9 testes OK.

Correção das notas acima: a versão final usa conf=0.30 (não 0.25) e o manual_apresentacao.md já cita YOLOv8s. Revisão de consistência (02/12): relatório, manual e README alinhados com yolov8s, conf=0.30, OCR por recorte, nove serviços e 9 testes.
<!-- SECTION:NOTES:END -->
