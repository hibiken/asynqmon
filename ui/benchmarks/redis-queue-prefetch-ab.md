# Prefetch de filas Redis com cache já ativo

As duas variantes partem de `728a681` e mantêm a navegação sem recarga, o cache por ambiente, serviço e endereço e a atualização ao entrar. Um único teste de configuração, inserido na cópia temporária para o benchmark, liga ou desliga o prefetch automático.

## Método

Mesmo Chrome Headless Shell 131.0.6778.204, viewport de 1280 × 900, macOS arm64, Node 20.11.0 e Puppeteer Core 23.11.1 usados no [benchmark anterior](redis-queue-switch.md). O servidor HTTP local reutiliza os três ambientes sintéticos `a`, `b` e `c` com 25 filas e o mesmo serviço `jobs`. Somente `b` recebe 0 ou 400 ms de atraso artificial; `c` fica sem visita. Cada amostra abre um contexto novo e passa pelas mesmas pausas nas duas variantes.

- **Retorno rápido** percorre `a → b → a → b`. A navegação de `b` para `a` espera 125 ms após a primeira resposta renderizada de `b`. A volta final a `b` ocorre assim que a resposta fresca de `a` aparece.
- **Retorno após a espera** acrescenta `atraso de b + 125 ms` antes da última volta, tempo suficiente para concluir o prefetch de `b`.
- **Sem retornar à alternativa** percorre `a → b → a` com as mesmas etapas iniciais e encerra após a espera, sem mostrar outra vez as filas de `b`.

O `MutationObserver` marca a primeira linha no DOM e a linha fresca. A revisão embutida no nome da fila distingue um resultado da última visita de um pré-carregado. O Chrome DevTools Protocol marca o fim da transferência fresca e a duração do GET. O servidor registra a seleção, a revisão e se o GET de prefetch ocorreu antes do clique, terminou antes dele ou ficou sem ser consumido. A ordem das variantes se alterna a cada par, após um aquecimento descartado por variante e cenário.

## Resultados

Foram registradas 96 amostras, oito por variante, atraso e cenário. Tempos em ms, no formato mediana [mínimo–máximo]. A resposta fresca é o fim do GET que atualiza a tabela após o clique. A coluna seguinte mede o instante em que essa revisão aparece no DOM.

| Retorno a B | Prefetch | n | Primeira linha em cache | Resposta fresca | Linha fresca no DOM | Duração do GET fresco |
|---|---|---:|---:|---:|---:|---:|
| 0 ms, rápido | Desligado | 8 | 43,5 [39,7–53,1] | 12,6 [11,5–16,1] | 84,5 [78,1–99,2] | 1,3 [1,2–1,5] |
| 0 ms, rápido | Ligado | 8 | 42,6 [40,5–47,9] | 11,9 [11,4–15,8] | 80,8 [76,2–85,5] | 1,2 [1,0–1,3] |
| 0 ms, após a espera | Desligado | 8 | 51,0 [42,6–62,5] | 15,3 [13,5–23,1] | 100,3 [81,9–133,6] | 1,7 [1,3–2,0] |
| 0 ms, após a espera | Ligado | 8 | 46,8 [44,0–55,9] | 13,2 [12,4–18,1] | 89,7 [83,1–104,3] | 1,4 [1,2–1,8] |
| 400 ms, rápido | Desligado | 8 | 44,4 [41,7–49,4] | 416,2 [414,9–417,6] | 460,0 [453,8–464,4] | 403,0 [402,2–404,1] |
| 400 ms, rápido | Ligado | 8 | 43,1 [40,0–55,3] | 368,1 [360,8–371,2] | 411,1 [402,7–420,4] | 403,4 [402,2–404,0] |
| 400 ms, após a espera | Desligado | 8 | 53,9 [45,2–57,1] | 419,0 [415,8–427,5] | 462,2 [453,2–477,5] | 403,2 [402,4–403,8] |
| 400 ms, após a espera | Ligado | 8 | 47,5 [41,0–83,8] | 416,0 [413,1–430,9] | 457,2 [449,0–500,2] | 402,9 [401,2–406,9] |

Na primeira visita a `b`, nenhuma das variantes tinha cache. Com 400 ms de atraso, a primeira linha ficou entre 462,8 e 467,6 ms nas medianas das três combinações sem prefetch e entre 466,2 e 469,8 ms com prefetch.

- **Retorno rápido com 400 ms.** O prefetch ainda estava em curso nas oito amostras com a opção ligada. A primeira linha veio do cache anterior em ambas as variantes. O reaproveitamento do GET antecipou a resposta fresca em 48,1 ms e a linha fresca em 48,9 ms, pela diferença entre as medianas.
- **Retorno após a espera.** O GET prévio já havia terminado nas oito amostras de cada atraso. A linha em cache veio de `b2` com prefetch e de `b1` sem prefetch. Com 400 ms, `b2` havia terminado 159,0 ms antes do clique na mediana. Ainda houve outro GET completo, `b3`, que só antecipou em 5,0 ms a mediana da linha fresca perante a variante sem prefetch. Os intervalos observados das duas variantes se sobrepõem.
- **Retorno rápido com 0 ms.** O prefetch de `b` já havia concluído antes do clique nas oito amostras. A tela mostrou `b2` em cache e fez outro GET para `b3`.
- **Sem retorno a B.** O prefetch de `b` terminou e sua resposta ficou sem uso nas 16 sessões com a opção ligada. Ao voltar a `a` nas sessões com 400 ms em `b`, a primeira linha levou 51,3 ms sem prefetch e 51,7 ms com prefetch na mediana. A linha fresca levou 95,7 e 96,1 ms, respectivamente.

### GETs por percurso

Cada contagem foi idêntica nas oito amostras da combinação. Todas as sessões carregaram um documento e fizeram um GET de descoberta.

| Cenário | `/api/queues` desligado a / b / c | `/api/queues` ligado a / b / c | `/api/queue_stats` em ambas a / b / c |
|---|---:|---:|---:|
| Retorno rápido, 0 ms | 2 / 2 / 0 | 4 / 3 / 0 | 4 / 4 / 0 |
| Retorno rápido, 400 ms | 2 / 2 / 0 | 4 / 2 / 0 | 4 / 4 / 0 |
| Retorno após a espera, 0 ou 400 ms | 2 / 2 / 0 | 4 / 3 / 0 | 4 / 4 / 0 |
| Sem retorno a B, 0 ou 400 ms | 2 / 1 / 0 | 3 / 2 / 0 | 4 / 2 / 0 |

No retorno rápido com 400 ms, o GET antecipado de `b` substituiu a nova leitura de `b`. Após a espera, o prefetch completou uma leitura que serviu como cache e a volta fez outra leitura completa. Nas duas situações o prefetch adicionou trabalho em `a`, incluindo uma leitura extra após a última volta a `b`.

## Recomendação

Remover o prefetch automático e manter o cache com atualização ao entrar. O cache já mostrou a linha entre 43,5 e 53,9 ms nas medianas sem prefetch. Com a opção ligada, o ganho mais claro ficou na atualização da volta rápida ao destino lento. Após a espera, o percurso subiu de quatro para sete GETs de filas e a revisão fresca chegou em tempo semelhante. Nas sessões sem volta, os GETs subiram de três para cinco, incluindo a leitura de `b` que a tabela não usou. A primeira linha pode estar mais recente quando há prefetch concluído. O mock não quantifica o valor dessa diferença em produção.

O patch local mantém a chave completa do cache, o refresh da seleção ativa, o reaproveitamento de leituras equivalentes em curso e a proteção por visita para respostas e ações obsoletas.

## Validação do patch

Passaram 36 testes em cinco suítes da UI, os testes e o build Go, a checagem de tipos com TypeScript 5.8.3 e o build de produção da UI. O teste de integração cobre retorno com cache e indicador, falha de atualização, histórico, serviço distinto no mesmo endereço, deduplicação de chamadas pendentes na reentrada e isolamento de respostas e ações tardias. O script também passou com o bundle final sem prefetch e no modo do benchmark histórico, com uma amostra por combinação nessas checagens adicionais.

## Reprodução

A partir da raiz, com as dependências da UI instaladas:

```sh
ab_dir=$(mktemp -d)
tools_dir=$(mktemp -d)
git archive 728a681 ui | tar -xf - -C "$ab_dir"
ln -s "$(pwd)/ui/node_modules" "$ab_dir/ui/node_modules"
python3 - "$ab_dir/ui/src/actions/queuesActions.ts" <<'PY'
from pathlib import Path
import sys

p = Path(sys.argv[1])
source = p.read_text()
original = "if (!queues.fresh && alternative && getState().connections.visit === visit)"
variant = 'if (process.env.REACT_APP_BENCHMARK_PREFETCH !== "off" && !queues.fresh && alternative && getState().connections.visit === visit)'
assert source.count(original) == 1
p.write_text(source.replace(original, variant))
PY
(
  cd "$ab_dir/ui" || exit
  for mode in off on; do
    NODE_OPTIONS=--openssl-legacy-provider BUILD_PATH="$ab_dir/$mode" \
      REACT_APP_BENCHMARK_PREFETCH="$mode" node node_modules/react-scripts/bin/react-scripts.js build || exit
  done
)
npm install --prefix "$tools_dir" puppeteer@23.11.1
chrome=$(find "$HOME/.cache/puppeteer/chrome-headless-shell" -type f \
  -path '*/mac_arm-131.0.6778.204/*/chrome-headless-shell' -print -quit)
PUPPETEER_MODULE="$tools_dir/node_modules/puppeteer-core" \
  node ui/benchmarks/redis-queue-switch.cjs --prefetch-ab "$ab_dir/off" "$ab_dir/on" "$chrome" 8 \
  > redis-queue-prefetch-ab-results.json
```

Em outro SO ou arquitetura, aponte `chrome` para o binário correspondente. O JSON registra as amostras individuais, os tempos e os GETs por ambiente.

## Limites

Os 400 ms simulam a espera por uma resposta HTTP, sem Redis real, carga dos handlers Go, competição por conexões ou dados de produção. As revisões sintéticas permitem rastrear a origem da linha, mas não estimam a frequência de mudança das filas em uso real. O instante da primeira linha é medido no DOM. A frequência real de retornos rápidos também não foi medida.

A revisão automática bloqueou a checagem complementar com o `.env` original por exigir autorização direta para acessar os dois Redis reais, diante da instrução inicial de usar apenas dados sintéticos. Nenhuma conexão real foi aberta, e o resultado controlado sustenta a recomendação acima.
