# SaniWeb — Dimensionamento de Redes Coletoras de Esgoto na Web

Plataforma web profissional para **traçado e dimensionamento de redes coletoras de esgoto sanitário**
(incluindo redes condominiais), com motor de cálculo portado do plugin QGIS
[saniHUB RedBasica (EL-BID)](https://github.com/EL-BID/red_basica).

Tudo roda no navegador — nenhum servidor ou instalação de GIS é necessária.

## Funcionalidades

- **Editor de rede sobre mapa** (OpenStreetMap / imagem de satélite Esri):
  desenho de coletores nó a nó no sentido do escoamento, arraste de nós, inversão de trechos,
  detecção automática de topologia (coletor tronco, coletores secundários, junções com até
  3 chegadas por nó — principal + M1 + M2), exutório automático.
- **Motor de cálculo idêntico ao RedBasica** (validado numericamente contra o código Python original):
  - Vazões: economias (QE) × taxa de ocupação × consumo per capita × coeficiente de retorno,
    coeficientes k1/k2, vazões concentradas, contribuição linear distribuída por população,
    infiltração acumulada por extensão, vazão mínima de projeto (NBR 9649);
  - Hidráulica de seção circular parcialmente cheia (Manning) com solução iterativa do ângulo
    molhado θ: lâmina absoluta e relativa (y/D), raio hidráulico, **tensão trativa**,
    velocidade, velocidade crítica e diâmetro mínimo teórico;
  - Profundidades e cotas: recobrimentos mínimos (rua/passeio), declividades mínimas por DN,
    compatibilização de cotas nas junções, degraus e tubos de queda, profundidades forçadas;
  - **DN Crescente** (iterativo, nunca reduz diâmetro para jusante), **Ajuste de NA**
    (compatibilização das linhas d'água nas junções), **Declividade mínima** e
    **Escavação mínima**;
  - Seleção automática do dispositivo de inspeção (CI/PV/TL) por profundidade e DN.
- **Planilha de cálculo** completa e editável (QE, Qc, DN fixo, profundidades forçadas,
  comprimento) com destaque de não conformidades (lâmina, trativa, velocidade crítica,
  declividade, degraus).
- **Perfil longitudinal** por coletor: terreno, coletor, lâmina d'água (NA), dispositivos,
  profundidades, com exagero vertical ajustável.
- **Relatório**: extensão por DN, dispositivos, vazão máxima, profundidade máxima,
  volume estimado de escavação e lista de não conformidades.
- **Critérios de projeto configuráveis** (consumo per capita, k1/k2, C, infiltração,
  trativa mínima, lâmina máxima, DN mínimo, declividades mínimas, recobrimentos, degraus)
  + tabela de tubulações/materiais/n de Manning + dispositivos de inspeção.
- **Persistência e intercâmbio**: salvamento automático no navegador, projeto em `.json`,
  importação/exportação de **GeoJSON** (traçado e resultados), planilha em **CSV** e
  **XLSX** (4 abas: cálculo, contribuições, nós, resumo).
- **Cotas automáticas do terreno**: botão **⛰ Cotas** consulta o modelo digital de elevação
  (SRTM 30 m via OpenTopoData, com fallback Open-Elevation) e preenche a cota de todos os
  nós — equivalente a amostrar o MDT no QGIS.
- **Distribuição de vazões** (equivalente à ferramenta Voronoi do RedBasica):
  distribuição de economias proporcional ao comprimento dos trechos, e importação de
  **lotes/ligações em GeoJSON** com atribuição automática de cada lote ao trecho mais
  próximo (métodos: economias → QE, população → QE, vazão → Qc concentrada).
- **Exportação CAD (DXF R12)**: planta da rede (trechos, setas de fluxo, nós com CT/CF/h)
  e perfis longitudinais anotados, em camadas separadas — validado com parser ezdxf.
- **Exportação EPA SWMM (.inp)**: junções, exutórios, condutos circulares, vazões de
  projeto e coordenadas — validado executando o motor SWMM 5 real.
- **Edição de traçado**: dividir trecho (insere nó no ponto médio repartindo o QE),
  inverter sentido, arrastar nós, exclusão em cadeia.

## Como executar

```bash
npm install
npm run dev        # desenvolvimento — http://localhost:5173
npm run build      # produção — gera dist/
npm run preview    # serve o build de produção
```

Abra o app, clique em **🗀 Projeto → ★ Carregar exemplo** e depois em **▶ Calcular**
e **DN Crescente** para ver o fluxo completo.

## Fluxo de trabalho

1. Desenhe a rede com a ferramenta **↘ Coletor** (sempre de montante para jusante);
2. Informe a **cota do terreno** de cada nó (painel direito);
3. Informe as **economias (QE)** e vazões concentradas de cada trecho;
4. Ajuste **Critérios**, **Tubos** e **Vazões** conforme o projeto;
5. **▶ Calcular** → **DN Crescente** → **Ajustar NA**;
6. Verifique a **planilha**, o **perfil** e o **relatório**; exporte CSV/GeoJSON.

## Testes

O motor hidráulico é validado contra valores de referência gerados pelo código Python
original do RedBasica (`tests/ref_values.json`):

```bash
npx esbuild tests/engine.test.ts --bundle --platform=node --format=cjs --outfile=tests/engine.test.cjs
node tests/engine.test.cjs
```

## Arquitetura

```
src/
  engine/
    hydraulics.ts   # funções hidráulicas (porta 1:1 de Calculation.py)
    topology.ts     # resolução de topologia: coletores, junções M1/M2, ordem topológica
    calculator.ts   # pipeline completo: vazões → profundidades → hidráulica → NA → iterações
  data/defaults.ts  # critérios saniHUB padrão, tubos DN100–1000, materiais, dispositivos
  store.ts          # estado global (Zustand) + persistência localStorage
  io.ts             # importação/exportação JSON, GeoJSON, CSV
  components/       # MapEditor (Leaflet), CalcTable, ProfileView, Report, diálogos
```

## Licença / créditos

Motor de cálculo derivado do [saniHUB RedBasica](https://github.com/EL-BID/red_basica)
(EL-BID). Este projeto não é afiliado ao BID.
