---
id: TASK-23
title: Simular as leituras do sensor
status: Done
assignee:
  - '@davidson'
created_date: '2026-12-02T13:54:48Z'
updated_date: '2026-12-02T14:16:29Z'
labels: []
dependencies: []
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
O professor mudou o escopo: não haverá sensor físico, as leituras serão simuladas. Um serviço no compose precisa gravar leituras plausíveis de estufa no bucket horticultura para a tela e os alertas funcionarem na demonstração.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Serviço sensor-simulator grava no bucket horticultura a cada SIMULATOR_INTERVAL_SECONDS (padrão 10) no formato das leituras de teste
- [x] #2 Valores variam suavemente dentro dos limites ALERT_* e picos ocasionais (chance configurável no .env) disparam alertas
- [x] #3 Usa SIMULATOR_TOKEN só de escrita; sem token ou com token recusado o serviço espera e tenta de novo sem cair
- [x] #4 Cada leitura gravada aparece no log do serviço
- [x] #5 README documenta a criação do token; README, relatório e diagrama de sequência falam em simulador de leituras e o relatório não tem mais [A PREENCHER] sobre leituras reais
- [x] #6 Stack testada: leituras em Última hora, algum alerta disparado e coleção do Bruno passando
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Serviço sensor-simulator (Node sem dependências) com Dockerfile
2. Compose, .env.example e README (token de escrita)
3. Relatório e diagrama de sequência
4. Subir a stack, conferir tela/alertas e rodar o Bruno
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Simulador em Node sem dependências (sensor-simulator/). Faixa normal calculada a partir dos ALERT_* do .env; se os limites não comportam a faixa padrão (o .env local tem ALERT_TEMPERATURE_MAX=20), usa a folga entre eles. Testado: 13 leituras na última hora pela API e pela tela, alerta Umidade baixa disparado por um pico, Bruno 16/16.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Serviço sensor-simulator grava leituras simuladas no bucket horticultura com token só de escrita; README, relatório e diagrama de sequência atualizados. Verificado com a stack no ar (tela e Bruno 16/16). O PNG do diagrama não foi regenerado (sem PlantUML na máquina). Aguardando revisão do Davidson para marcar Done.
<!-- SECTION:FINAL_SUMMARY:END -->
