# Troca de ambiente Redis com cache de filas

A comparação parte de `7d5cb8855cf29ae0d1331fc1a34f813d1cdc5f66` e mede o dashboard antes e depois do patch. O cache fica na memória da aba durante a navegação. A chave inclui endereço, ambiente e serviço ou conexão. Ao abrir a tabela, a primeira leitura bem-sucedida da seleção ativa dispara até um prefetch para a última seleção diferente visitada. Se o prefetch ainda estiver em curso ao voltar, a leitura ativa compartilha a requisição. Se já terminou, o dashboard mostra seu resultado e solicita novos dados.

A decisão sobre o prefetch foi tomada em uma medição A/B que mantém o cache ativo nas duas variantes. [Parecer A/B](redis-queue-prefetch-ab.md)

## Método

- Mesmo processo do Chrome Headless Shell 131.0.6778.204, mesma máquina macOS 26.7.3 arm64, viewport de 1280 × 900, Node 20.11.0 e Puppeteer Core 23.11.1. Cada amostra começa em um contexto isolado do navegador. Os builds de produção usam as mesmas dependências JavaScript. O servidor local serve a SPA, remove as fontes remotas e fornece as respostas sintéticas.
- Três ambientes `a`, `b` e `c`, com 25 filas por resposta e o mesmo serviço `jobs`. A navegação segue `a → b → a → b`, sem visitar `c`. A primeira e a última chegada a `b` são medidas. Em cada resposta, o nome da primeira fila inclui o ambiente e a revisão da requisição, como `b-q00-r2`.
- Depois da primeira chegada a `b`, há uma pausa fixa de 125 ms antes de voltar a `a`. Na última ida para `b`, o cenário de prefetch concluído espera `atraso de b + 125 ms` depois da atualização de `a`. O cenário em curso volta assim que a atualização de `a` é observada. A base percorre a mesma sequência e usa as mesmas pausas.
- O relógio começa no evento de clique do seletor. Um `MutationObserver` registra a primeira linha de `b` inserida no DOM e a primeira linha da revisão esperada com a atualização encerrada. O CDP mede a requisição `/api/queues` que produziu a revisão fresca, do início ao fim da transferência. O script verifica o cabeçalho de seleção, as revisões, a indicação de atualização, o estado do prefetch no clique e a contagem de requisições.
- Foi descartado um aquecimento por combinação de versão e cenário. Foram registradas oito amostras por combinação, alternando a ordem base/patch. Os cenários usam 0 ms de atraso artificial e 400 ms somente nas respostas de `b`. Todos os demais endpoints do mock respondem sem atraso artificial.

## Resultados

Tempos em ms, no formato mediana [mínimo–máximo]. Na primeira visita, a primeira linha já é fresca. A coluna da API mede a requisição inteira, inclusive quando ela começou antes do clique.

### Primeira visita a `b`

| Cenário do retorno | Versão | n | Primeira linha | Linha fresca | `/api/queues` |
|---|---|---:|---:|---:|---:|
| 0 ms, prefetch concluído | Base | 8 | 128,8 [125,7–134,4] | 128,8 [125,7–134,4] | 1,1 [1,1–1,4] |
| 0 ms, prefetch concluído | Patch | 8 | 64,8 [61,7–70,4] | 64,8 [61,7–70,4] | 1,3 [1,1–1,4] |
| 400 ms, prefetch concluído | Base | 8 | 536,9 [522,4–579,2] | 536,9 [522,4–579,2] | 403,0 [401,9–404,0] |
| 400 ms, prefetch concluído | Patch | 8 | 469,2 [461,6–752,1] | 469,2 [461,6–752,1] | 403,4 [402,6–434,7] |
| 400 ms, prefetch em curso | Base | 8 | 517,7 [511,3–548,0] | 517,7 [511,3–548,0] | 402,6 [402,0–403,5] |
| 400 ms, prefetch em curso | Patch | 8 | 463,0 [455,1–479,6] | 463,0 [455,1–479,6] | 402,4 [402,0–403,2] |

### Retorno a `b`

| Cenário do retorno | Versão | n | Primeira linha | Linha fresca | `/api/queues` |
|---|---|---:|---:|---:|---:|
| 0 ms, prefetch concluído | Base | 8 | 122,8 [117,9–132,3] | 122,8 [117,9–132,3] | 1,1 [1,0–1,3] |
| 0 ms, prefetch concluído | Patch | 8 | 42,5 [40,9–46,6] | 80,6 [78,2–86,9] | 1,4 [1,0–1,7] |
| 400 ms, prefetch concluído | Base | 8 | 540,1 [525,4–548,8] | 540,1 [525,4–548,8] | 402,8 [401,9–403,7] |
| 400 ms, prefetch concluído | Patch | 8 | 53,1 [43,5–92,1] | 476,8 [463,1–495,8] | 402,9 [402,1–404,4] |
| 400 ms, prefetch em curso | Base | 8 | 535,7 [511,4–567,0] | 535,7 [511,4–567,0] | 402,6 [402,3–406,2] |
| 400 ms, prefetch em curso | Patch | 8 | 44,5 [39,1–63,8] | 410,0 [403,9–418,2] | 402,8 [402,0–403,5] |

Com 400 ms de atraso e prefetch concluído, a mediana até a primeira linha caiu de 540,1 para 53,1 ms. A revisão em cache apareceu entre 343,2 e 373,9 ms antes de o servidor finalizar a resposta fresca. Com prefetch em curso, a primeira linha caiu de 535,7 para 44,5 ms, e a revisão fresca apareceu em 410,0 ms. Em todas as 24 amostras do patch, a primeira linha do retorno tinha a revisão anterior e o indicador `Refreshing queues…`.

### Requisições por percurso

| Versão e cenário | `/api/queues` a / b / c | `/api/queue_stats` a / b / c | Documentos | Descoberta |
|---|---:|---:|---:|---:|
| Base, todos os cenários | 2 / 2 / 0 | 4 / 4 / 0 | 4 | 4 |
| Patch, prefetch concluído | 4 / 3 / 0 | 4 / 4 / 0 | 1 | 1 |
| Patch, prefetch em curso | 4 / 2 / 0 | 4 / 4 / 0 | 1 | 1 |

As contagens foram iguais nas oito amostras de cada combinação. O patch iniciou três prefetches no percurso, sempre para a última seleção visitada. No cenário em curso, a última visita a `b` reaproveitou seu prefetch pendente, economizando um GET. Quando o prefetch de `b` já estava concluído, a aplicação mostrou a revisão pré-carregada e buscou outra. O terceiro ambiente ficou com zero requisições.

## Validação funcional

- O teste de integração em `ui/src/App.queueCache.test.tsx` controla as respostas individualmente. Cobre primeira visita, linha em cache com indicador de atualização e URL da fila no escopo certo, retorno com prefetch em curso e concluído, seleção de serviços que compartilham endereço, rejeição e resultados fora de ordem, voltar/avançar e a resposta tardia de uma ação de pausa em uma fila de mesmo nome em outro ambiente.
- `CI=true node node_modules/react-scripts/bin/react-scripts.js test --watchAll=false --runInBand` passou nas 5 suítes, com 36 testes. `go test -count=1 ./...` e `go build -buildvcs=false ./cmd/asynqmon` passaram com os assets atualizados.
- Os builds CRA concluíram com aviso de sourcemap de uma dependência Redux Toolkit e aviso de base de navegadores desatualizada. A checagem direta com o TypeScript 4.2.4 encontrou sintaxe mais recente em declarações instaladas do Babel. A checagem com TypeScript 5.8.3 e `--useUnknownInCatchVariables false --noEmit` passou, preservando a configuração de captura de exceções da versão antiga.

## Reprodução

A partir da raiz do repositório, com as dependências da UI instaladas:

```sh
baseline=$(mktemp -d)
patch=$(mktemp -d)
tools_dir=$(mktemp -d)
git archive 7d5cb885 ui | tar -xf - -C "$baseline"
git archive 728a681 ui | tar -xf - -C "$patch"
ln -s "$(pwd)/ui/node_modules" "$baseline/ui/node_modules"
ln -s "$(pwd)/ui/node_modules" "$patch/ui/node_modules"
(cd "$baseline/ui" && NODE_OPTIONS=--openssl-legacy-provider yarn build)
(cd "$patch/ui" && NODE_OPTIONS=--openssl-legacy-provider yarn build)
npm install --prefix "$tools_dir" puppeteer@23.11.1
chrome=$(find "$HOME/.cache/puppeteer/chrome-headless-shell" -type f \
  -path '*/mac_arm-131.0.6778.204/*/chrome-headless-shell' -print -quit)
PUPPETEER_MODULE="$tools_dir/node_modules/puppeteer-core" \
  node ui/benchmarks/redis-queue-switch.cjs "$baseline/ui/build" "$patch/ui/build" "$chrome" 8 \
  > redis-queue-switch-results.json
```

Em outro SO ou arquitetura, ajuste `chrome` para o executável 131.0.6778.204 correspondente. O JSON contém os tempos por amostra, as revisões de cada linha e as requisições por ambiente.

## Limites

A medição registra a linha no DOM. A apresentação do quadro na tela depende do navegador. As respostas sintéticas controlam a latência e permitem identificar a revisão exibida. Dados reais, Redis local e a execução dos handlers Go contra Redis ficaram fora da medição. Os testes Go foram executados separadamente. O PR #6 mede paralelismo no backend em outro experimento e ficou fora da comparação.
