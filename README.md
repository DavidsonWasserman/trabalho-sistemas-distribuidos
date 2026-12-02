# Trabalho de Sistemas Distribuídos

Sistema em contêineres Docker com autenticação, leituras simuladas e dados
das fotos no InfluxDB e originais das fotos no SeaweedFS, atrás de um Nginx.
O planejamento e os diagramas UML estão em `docs/`.

## Requisito de escalabilidade horizontal

Os serviços devem poder operar com múltiplas réplicas sem perda de
funcionalidade. As operações, os dados e as regras do sistema devem permanecer
consistentes quando as requisições forem distribuídas entre réplicas.

## O que já roda

| Serviço        | O que é                                                     | Acesso                     |
|----------------|-------------------------------------------------------------|----------------------------|
| `nginx`        | Tela do cliente e proxy reverso                              | http://localhost:8080      |
| `auth-service` | Microsserviço de autenticação (adaptado do Nooneurose)      | só pela rede interna       |
| `auth-db`      | PostgreSQL com a tabela de usuários                         | só pela rede interna       |
| `redis`        | Contadores de tentativas de login compartilhados            | só pelo autenticador       |
| `vision-service` | Detecção de objetos e OCR das fotos                        | só pela rede interna       |
| `data-service` | Recebe fotos, coordena a análise e integra as consultas    | através do Nginx           |
| `sensor-simulator` | Simulador de leituras: grava no InfluxDB a cada 10 s | só pela rede interna       |
| `influxdb`     | InfluxDB 2 OSS com as leituras e os dados das fotos         | só pela rede interna       |
| `influx-check` | Consulta de teste executada sob demanda pelo Compose       | saída no terminal          |
| `influx-query` | Consulta de leituras por período pelo serviço de dados     | JSON no terminal           |
| `seaweedfs`    | Armazenamento dos originais das fotos via API S3            | só pela rede interna       |

## Como subir

```bash
cp -n .env.example .env
```

No `.env`, preencha as credenciais do autenticador,
`INFLUX_LOCAL_ADMIN_PASSWORD` (ao menos 8 caracteres) e
`INFLUX_LOCAL_ADMIN_TOKEN` (por exemplo, gerado com `openssl rand -hex 32`).
Os três tokens do InfluxDB, `INFLUX_TOKEN`, `INFLUX_PHOTOS_TOKEN` e
`SIMULATOR_TOKEN`, são criados depois da primeira inicialização, conforme a seção [Leituras do InfluxDB](#leituras-do-influxdb).
Prepare também as credenciais do SeaweedFS conforme a seção
[Armazenamento de fotos](#armazenamento-de-fotos). Em seguida, use o Docker Compose v2.

```bash
docker compose up -d --build --wait
docker compose ps
```

Para executar com duas réplicas do autenticador:

```bash
docker compose up -d --build --wait --scale auth-service=2
```

O Nginx distribui as requisições entre as réplicas e aplica às rotas públicas da
API um limite de 20 requisições por segundo por IP, com rajada de 60 e resposta
HTTP 429 ao exceder. A busca de usuários e os endpoints de análise e saúde ficam
na rede interna. O Nginx oculta a versão nas respostas públicas.

O login usa uma cota adicional compartilhada no Redis. Cada IP tem dez POSTs
em 15 minutos contados a partir da primeira tentativa, incluindo tentativas
inválidas. As demais recebem HTTP 429 até a janela vencer. Se o Redis ficar
indisponível, o login responde HTTP 503. Ao executar o autenticador fora do
Compose, `REDIS_URL` tem como padrão `redis://127.0.0.1:6379`.

Use `docker compose down` para parar os serviços. A opção `-v` também apaga
os usuários cadastrados, os contadores de login, os dados e credenciais locais
do InfluxDB (leituras e dados das fotos) e os originais armazenados no SeaweedFS.

## Armazenamento de fotos

```bash
mkdir -p secrets
cp -n seaweedfs/s3.example.json secrets/seaweedfs-s3.json
```

Em `secrets/seaweedfs-s3.json`, substitua cada `secretKey` por um valor
diferente, gerado com `openssl rand -hex 32`. O arquivo local é ignorado
pelo Git e precisa ser legível pelo usuário `seaweed` do contêiner (UID 1000).

Para subir somente o armazenamento, execute `docker compose up -d --wait seaweedfs`.
O SeaweedFS cria o bucket `fotos` na inicialização e mantém os arquivos e os
metadados no volume `seaweedfs-data`.

Os serviços da rede interna usam o endpoint `http://seaweedfs:8333` com
endereçamento S3 por caminho (path-style). Use a identidade `envio` para
gravar objetos e a identidade `consulta` para listar e recuperar objetos
do bucket. Uma tentativa de gravação com `consulta` recebe `403 AccessDenied`.
No `.env`, preencha `PHOTO_S3_ACCESS_KEY` e `PHOTO_S3_SECRET_KEY` com o
`accessKey` e o `secretKey` da identidade `envio` do arquivo local.
Para exibir os originais na tela, preencha também `PHOTO_S3_READ_ACCESS_KEY`
e `PHOTO_S3_READ_SECRET_KEY` com os valores da identidade `consulta`.

## Envio de fotos

Com a stack em execução, faça login com uma conta administradora e use o
token retornado. O corpo é o arquivo JPEG original, com limite de 10 MiB.

```bash
curl -i http://localhost:8080/api/photos \
     -H "Authorization: Bearer $T" \
     -H 'Content-Type: image/jpeg' \
     --data-binary @foto.jpg
```

O horário vem de `DateTimeOriginal` no EXIF. O sistema respeita
`OffsetTimeOriginal` quando a câmera o informa e usa `America/Sao_Paulo`
quando o offset está ausente. JPEGs sem data, com horário inválido ou fora do
intervalo aceito pelo InfluxDB (anos de 1678 a 2261) recebem `400`. A resposta
`201` inclui `id` (UUID em texto), `capturedAt` em UTC, `originalBucket`,
`originalKey`, `yoloResult` e `tesseractResult`. Reenviar a mesma foto
gera um novo registro e uma nova análise.

Se a análise falhar ou o InfluxDB recusar a gravação, o original é removido
do SeaweedFS. Quando o resultado da gravação é incerto (tempo esgotado, falha
de rede ou erro interno do InfluxDB), o original é preservado e sua chave é
registrada no log do serviço de dados.

## Consulta por período

Abra [a tela do cliente](http://localhost:8080/) com a stack em execução.
Entre com uma conta cadastrada; o período já vem preenchido com a última hora.
Informe início e fim no horário de Brasília (ou use os atalhos **Última hora** e
**Hoje**) e clique em **Consultar**. Todos os horários da tela estão em Brasília;
a API continua recebendo e devolvendo UTC. O painel mostra gráficos de
temperatura, umidade, pressão e RSSI, uma tabela com os valores exatos e a variação entre a primeira e a última leitura
disponível de cada medida. A variação da umidade aparece em pontos percentuais.

Em **Alertas do período**, cada condição atingida mostra o limite, a quantidade
de leituras e o menor ou maior valor observado, com o horário de Brasília da primeira
ocorrência desse valor. O painel aplica às leituras do intervalo os limites
definidos no `.env`, incluindo a igualdade com o limite e ignorando valores
ausentes. Os valores de exemplo, plausíveis para uma estufa, são:

| Medida | Variáveis | Alerta de valor baixo | Alerta de valor alto |
| --- | --- | ---: | ---: |
| Temperatura | `ALERT_TEMPERATURE_MIN` / `_MAX` | ≤ 18 °C | ≥ 30 °C |
| Umidade relativa | `ALERT_HUMIDITY_MIN` / `_MAX` | ≤ 55% | ≥ 85% |
| Pressão | `ALERT_PRESSURE_MIN` / `_MAX` | ≤ 100 500 Pa | ≥ 102 000 Pa |

Para mudar os limites, edite as seis variáveis `ALERT_*` no `.env` (o modelo
está em `.env.example`), usando apenas números, com ponto decimal e sem
unidade (°C, %, Pa), e recrie o Nginx, que gera `/alert-limits.json` ao iniciar:

```bash
docker compose up -d nginx
```

Recarregue a página no navegador e consulte o período de novo. Se o painel
mostrar "Limites de alerta indisponíveis", confira os valores no `.env`.

Em **Fotos e análises**, escolha uma foto de referência para ver o JPEG original,
o horário de captura, os objetos detectados e o texto reconhecido. Se houver
outra foto no intervalo, selecione-a em **Foto para comparar**. O painel exibe
as duas fotos e as diferenças calculadas pelo serviço de dados na consulta,
incluindo a variação de contagem por classe e a indicação de mudança no OCR.

O cadastro de uma conta cliente está no
[roteiro de demonstração](#roteiro-de-demonstração).

Clientes e administradores autenticados podem consultar o mesmo intervalo de
leituras e fotos pelo Nginx. Configure os tokens do InfluxDB conforme
a seção [Leituras do InfluxDB](#leituras-do-influxdb). Com o Nginx já em execução,
recrie o serviço de dados e reinicie o proxy após alterar o `.env`.

```bash
docker compose up -d data-service
docker compose restart nginx
```

```bash
curl -G http://localhost:8080/api/period \
     -H "Authorization: Bearer $T" \
     --data-urlencode 'start=2026-11-17T12:00:00Z' \
     --data-urlencode 'end=2026-11-17T13:00:00Z'
```

`start` e `end` aceitam horários ISO 8601 em UTC com sufixo `Z` e até três
casas decimais nos segundos. O início é inclusivo e o fim é exclusivo.
A resposta `200` inclui os arrays `measurements` e `photos`. Cada foto é
selecionada por `capturedAt` e inclui a referência ao original e os resultados
persistidos da análise. Uma fonte sem registros retorna seu array vazio.
Para obter o JPEG original, use `GET /api/photos/<id>/original` com o mesmo
token, em que `<id>` é o UUID da foto.

- `includeVariations=true` acrescenta `variations` à resposta. Para
  `temperature`, `humidity`, `pressure` e `rssi`, o valor é a última leitura
  disponível menos a primeira, na unidade do campo. Com menos de dois
  horários com valores para um campo, a variação é `null`.
- `fromPhotoId=<id>&toPhotoId=<id>` acrescenta `photoComparison` com os IDs
  de duas fotos distintas,
  `detectionChanges` (classes YOLO cujas contagens mudaram, com `delta` da
  segunda foto em relação à primeira) e `ocr` (campos `fromText`, `toText` e
  `changed`). Quando falta o OCR de alguma foto, o texto correspondente e
  `changed` são `null`. A comparação usa os resultados já gravados.

Datas inválidas, início igual ou posterior ao fim e parâmetros de comparação
inválidos recebem `400`. Token ausente ou inválido recebe `401`. Se algum dos
IDs pedidos estiver fora do período ou não existir, a consulta recebe `404`.

## Dados das fotos no InfluxDB

O serviço de dados grava cada foto no bucket `fotos` do mesmo InfluxDB das
leituras, na measurement `photos`. O horário de captura é o timestamp do
ponto, e a tag `id` guarda o UUID da foto, o mesmo da chave do original no
SeaweedFS (`<capturedAt>-<id>.jpg`). Cada foto forma uma série própria, então
duas fotos com o mesmo horário não se sobrescrevem. Os campos são textos:

| Campo             | Conteúdo                                                   |
|-------------------|------------------------------------------------------------|
| `originalBucket`  | Bucket do original no SeaweedFS (`fotos`)                  |
| `originalKey`     | Chave do original no SeaweedFS                             |
| `yoloResult`      | JSON com as detecções do YOLO                              |
| `tesseractResult` | JSON com o texto do Tesseract, ausente se o OCR não rodou  |

O bucket `fotos` é criado na primeira inicialização do volume `influxdb-data`.
Se o volume foi criado antes, crie o bucket uma vez:

```bash
docker compose exec -T influxdb influx bucket create --org horticultura-local --name fotos
```

Para conferir as fotos gravadas, execute:

```bash
docker compose exec -T influxdb influx query \
    'from(bucket: "fotos") |> range(start: 0) |> filter(fn: (r) => r._measurement == "photos")'
```

O módulo `photoMetadata.ts` do serviço de dados expõe
`createPhotoMetadataRepository`, que recebe o endereço, a organização e uma
função que devolve o token. Use `insertPhotoMetadata` para gravar uma foto,
`listPhotoMetadata(inicio, fim)` com objetos `Date` para consultar por horário
de captura (início inclusivo, fim exclusivo) e `findPhotoOriginal(id)` para
obter o bucket e a chave do original.

## Análise das fotos

Suba o serviço com `docker compose up -d --build --wait vision-service`.
O build inclui o YOLOv8n treinado em COCO e o Tesseract com português e inglês.
A análise roda em CPU, e o serviço fica disponível na rede interna em
`http://vision-service:8000`.

Envie o JPEG original no corpo de `POST /analyze`, com
`Content-Type: image/jpeg`. Para testar com um arquivo local sem publicar
a porta do serviço, execute:

```bash
docker compose exec -T vision-service python -c '
import sys
from urllib.request import Request, urlopen

request = Request("http://127.0.0.1:8000/analyze", data=sys.stdin.buffer.read(),
                  headers={"Content-Type": "image/jpeg"})
with urlopen(request, timeout=120) as response:
    print(response.read().decode())
' < foto.jpg
```

A lista `yoloResult` inclui apenas `cup`, `vase` e `potted plant`, com
`className`, `confidence` e `bbox` em pixels `[x1, y1, x2, y2]` após aplicar
a orientação EXIF. Com a lista vazia, `tesseractResult` é `null`. Se houver
uma detecção, o Tesseract lê a foto inteira uma vez e retorna
`{"text": ""}` quando não encontra texto, ou o texto reconhecido nesse campo.
O serviço retorna `415` para um tipo de mídia incompatível, `400` para um
JPEG inválido e `500` se a análise falhar.

Para rodar os testes da rota no contêiner, execute
`docker compose exec -T vision-service python - < vision-service/test_app.py`.

## Leituras do InfluxDB

Para subir somente o InfluxDB, execute
`docker compose up -d --wait influxdb`. Na primeira inicialização, o bucket
`fotos` é criado vazio e o bucket `horticultura` recebe seis pontos de teste
na measurement `measurements`, de
`2026-11-17T12:00:00Z` a `2026-11-17T12:50:00Z`, a cada 10 minutos.
Cada ponto contém `temperature` em °C, `humidity` em %, `pressure` em Pa
e `rssi` (sinal simulado).

O professor definiu que as leituras são simuladas, sem sensor físico. O serviço
`sensor-simulator` grava uma leitura nova em `horticultura` a cada
`SIMULATOR_INTERVAL_SECONDS` segundos (padrão 10), com o horário atual:
temperatura de 22 a 29 °C, umidade de 58 a 82 %, pressão perto de 101300 Pa e
`rssi` de -75 a -55, sempre dentro dos limites `ALERT_*`. Com a chance
`SIMULATOR_SPIKE_PROBABILITY` (padrão 0.05) uma leitura vira um pico que
ultrapassa um desses limites, para os alertas aparecerem. Cada leitura gravada
aparece em `docker compose logs sensor-simulator`.

São três tokens: um que só lê `horticultura` (serviço de dados), outro que
lê e grava `fotos` (serviço de dados) e outro que só grava em `horticultura`
(simulador). O comando abaixo cria os três com a configuração
administrativa criada dentro do contêiner na inicialização.

```bash
docker compose exec -T influxdb sh -ec '
  leituras=$(influx bucket list --org horticultura-local --name horticultura --hide-headers | cut -f1)
  fotos=$(influx bucket list --org horticultura-local --name fotos --hide-headers | cut -f1)
  printf "INFLUX_TOKEN="
  influx auth create --org horticultura-local --read-bucket "${leituras:?bucket horticultura ausente}" \
      --description leituras --hide-headers | cut -f3
  printf "INFLUX_PHOTOS_TOKEN="
  influx auth create --org horticultura-local --read-bucket "${fotos:?bucket fotos ausente}" \
      --write-bucket "$fotos" --description fotos --hide-headers | cut -f3
  printf "SIMULATOR_TOKEN="
  influx auth create --org horticultura-local --write-bucket "${leituras}" \
      --description simulador --hide-headers | cut -f3
'
```

Copie as três linhas para o `.env`, que é ignorado pelo Git, e recrie os
serviços com `docker compose up -d data-service sensor-simulator`. Enquanto o
`SIMULATOR_TOKEN` não existir, o simulador avisa no log e tenta de novo a cada
10 s, sem afetar os outros serviços. O `influx-check` e o
`influx-query` usam `INFLUX_TOKEN`.

```bash
docker compose run --rm influx-check
```

A consulta exibe a última leitura de cada campo por série. Na amostra local,
os quatro resultados têm o horário `2026-11-17T12:50:00Z`.

Para consultar um período pelo serviço de dados, informe o início e o fim em
ISO 8601 UTC. Este comando retorna as seis leituras da amostra.

```bash
docker compose --profile tools build influx-query
docker compose run --rm -T influx-query 2026-11-17T12:00:00Z 2026-11-17T13:00:00Z
```

Cada leitura traz `timestamp`, `temperature` (°C), `humidity` (% de umidade
relativa), `pressure` (Pa) e `rssi` (sinal simulado). O início é inclusivo e o
fim é exclusivo. Campos ausentes aparecem como `null` e períodos vazios
retornam `[]`.

## Rotas do autenticador

Todas passam pelo Nginx em `http://localhost:8080`.

| Método | Rota                | Precisa de token | O que faz                                   |
|--------|---------------------|------------------|---------------------------------------------|
| POST   | `/api/user`         | não              | Cadastra usuário (senha: 8+ caracteres, uma maiúscula e um número) |
| POST   | `/api/user/login`   | não              | Faz login e devolve o token JWT (vale 2 h)  |
| GET    | `/api/user/me`      | sim              | Diz de quem é o token; os outros serviços usam para validar |
| GET    | `/api/user/byId/:id`| sim              | Dados de um usuário (só interno: o Nginx devolve 404) |
| PATCH  | `/api/user`         | sim              | Altera nome ou senha do usuário logado      |

O token vai no cabeçalho `Authorization: Bearer <token>`.
O login aceita no máximo 10 tentativas a cada 15 minutos por IP.

### Perfis de cliente e administrador

O cadastro público cria clientes (`isAdmin: false`). O operador do ambiente
pode promover uma conta existente. Confirme o e-mail da conta antes de executar
o comando. A conta promovida aparece no resultado com `is_admin = t`.

```bash
ADMIN_EMAIL='admin@exemplo.com'
docker compose exec -T auth-db psql -U auth -d auth \
    -v ON_ERROR_STOP=1 -v admin_email="$ADMIN_EMAIL" <<'SQL'
UPDATE users
SET is_admin = true
WHERE email = :'admin_email'
RETURNING id, email, is_admin;
SQL
```

Se o comando retornar `UPDATE 0`, confira se o e-mail corresponde exatamente ao
da conta cadastrada. O endpoint `GET /api/user/me` informa o perfil atual.
O JWT emitido pelo login inclui `isAdmin` com o perfil no momento da emissão.
Após a promoção, faça login novamente para atualizar o JWT.

## Coleção de testes no Bruno

A coleção em [`bruno/`](bruno/) testa a API pelo Nginx em
`http://localhost:8080`. Suba a stack e configure os tokens do InfluxDB
antes da execução. Cadastre duas contas conforme o
[roteiro de demonstração](#roteiro-de-demonstração) e
[promova uma delas](#perfis-de-cliente-e-administrador).

Na raiz do repositório, copie a configuração de exemplo.

```bash
cp -n bruno/environments/exemplo.bru bruno/environments/local.bru
```

Em `bruno/environments/local.bru`, preencha os e-mails e as senhas das duas
contas. O Git ignora esse arquivo. Ajuste `baseUrl` se a demonstração usar
outro endereço do Nginx. O período padrão coincide com as leituras locais
de exemplo e inclui a captura do JPEG sintético que acompanha a coleção
(`2026-11-17T12:30:00Z`). Se alterar o período, mantenha esse instante no
intervalo.

No aplicativo Bruno, abra a pasta `bruno/`, selecione o ambiente `local`
e rode a coleção inteira em sequência. No terminal, rode o comando abaixo.
Não precisa instalar nada além do Node.js: o `npx` baixa o Bruno CLI 4.3.0, a
versão em que a coleção foi validada.
[Documentação do Bruno CLI](https://docs.usebruno.com/bru-cli/overview)

```bash
cd bruno
npx @usebruno/cli@4.3.0 run --env local
```

As requisições reutilizam os tokens dos dois logins e o ID do upload na mesma
execução. Cada rodada bem-sucedida grava um novo registro de foto. A suíte faz
três tentativas de login por rodada, sujeitas ao limite do autenticador de
dez tentativas a cada 15 minutos por IP.

## Roteiro de demonstração

```bash
# 1. Cadastro
curl -X POST localhost:8080/api/user -H 'Content-Type: application/json' \
     -d '{"name":"Ana","email":"ana@teste.com","password":"Senha123"}'

# 2. Login: guarda o token na variável T
T=$(curl -s -X POST localhost:8080/api/user/login -H 'Content-Type: application/json' \
     -d '{"email":"ana@teste.com","password":"Senha123"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")

# 3. Acesso com o token: funciona sem informar a senha de novo
curl localhost:8080/api/user/me -H "Authorization: Bearer $T"

# 4. Sem token ou com token adulterado: recusado (401)
curl -i localhost:8080/api/user/me
curl -i localhost:8080/api/user/me -H "Authorization: Bearer ${T}x"

# 5. Senha guardada com hash (bcrypt), nunca em texto
docker compose exec auth-db psql -U auth -d auth -c "select id, email, password from users;"
```

Depois do login, envie uma foto como administrador. A conta precisa ter o perfil
de administrador ([como promover](#perfis-de-cliente-e-administrador)); faça o
login de novo para obter o token atualizado. O horário da foto vem dos metadados
EXIF (`DateTimeOriginal`), então use uma foto tirada na hora, sem alterar os
metadados, para ela cair na consulta de "Última hora".

```bash
# 6. Envio da foto (administrador): devolve 201 com os dados e a análise
curl -i http://localhost:8080/api/photos \
     -H "Authorization: Bearer $T" \
     -H 'Content-Type: image/jpeg' \
     --data-binary @foto.jpg
```

Por fim, abra `http://localhost:8080`, entre com a conta e clique em
**Última hora** e em **Consultar**. A tela mostra as leituras do simulador, os
alertas dos picos e a foto enviada com o que o YOLO e o Tesseract identificaram.
