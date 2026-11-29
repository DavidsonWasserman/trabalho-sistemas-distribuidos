---
id: TASK-22
title: Usar o horário de Brasília na tela do cliente
status: Done
assignee:
  - '@davidson'
created_date: '2026-11-29T16:14:04Z'
updated_date: '2026-11-29T16:24:41Z'
labels: []
dependencies: []
type: enhancement
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A tela do cliente pede e mostra horários em UTC. O usuário deve informar o período e ver todos os horários no fuso de Brasília (UTC-3). A API continua recebendo e devolvendo UTC.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 O período é informado e todos os horários exibidos (tabela, alertas, fotos, eixos dos gráficos) estão em Brasília.
- [x] #2 Ao entrar, o período vem preenchido com a última hora; os atalhos 'Última hora' e 'Hoje' preenchem e consultam.
- [x] #3 A API segue em UTC: as requisições enviam start e end em ISO 8601 com Z.
- [x] #4 README e diagrama de sequência refletem o horário de Brasília na tela.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. client.js: converter a entrada de Brasília para UTC (offset fixo -03:00, sem horário de verão desde 2019) e formatar a saída com America/Sao_Paulo; charts.js usa o mesmo fuso.
2. index.html: rótulos em Brasília, botões de atalho; preencher a última hora ao entrar.
3. README e diagrama de sequência (regenerar o PNG com plantuml/plantuml:1.2025.4).
4. Verificar no navegador com respostas simuladas.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Verificado no navegador com respostas simuladas (sem Docker): ao entrar, início e fim vêm com a última hora em Brasília (12:15:12 a 13:15:12 com now = 16:15:12Z); 'Hoje' preenche 00:00 de Brasília até agora; período digitado 12:00–13:00 virou start=15:00Z e end=16:00Z na requisição; tabela, alerta e opção de foto mostram 12:00:00 para uma leitura de 15:00Z. node --check passou. PNG do diagrama regenerado com plantuml/plantuml:1.2025.4. Não commitado; aguardando revisão do Davidson antes de marcar Done.

Correção de CSS: os botões 'Última hora' e 'Hoje' usavam .secondary (fundo transparente) com o texto branco herdado de button, invisível sobre o fundo claro da página; o 'Sair' funciona porque fica no cabeçalho escuro. Adicionadas as regras .shortcuts .secondary (texto #246447) e o hover com texto branco em client.css. Conferido no navegador em http://localhost:8080/ com a stack no ar (a tela de entrada foi só exibida via DOM, sem login): cor computada do texto rgb(36,100,71), fundo transparente, borda mantida. Não commitado.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A tela do cliente informa e exibe todos os horários em Brasília (UTC-3, deslocamento fixo); a API segue em UTC. Ao entrar, o período vem com a última hora e os atalhos 'Última hora' e 'Hoje' preenchem e consultam. README e diagrama de sequência (PNG regenerado) atualizados. Verificado no navegador com respostas simuladas; sem Docker. Aprovado pelo Davidson.
<!-- SECTION:FINAL_SUMMARY:END -->
