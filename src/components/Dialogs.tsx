import { useRef, useState } from 'react'
import { useApp } from '../store'
import type { Criteria, FlowParams, Segment } from '../types'
import { distributeByLength, assignLotsToSegments, type LotMode } from '../flows'
import { exportSwmmInp } from '../swmm'
import { exportXlsx } from '../xlsx'
import { exportProjectJSON, exportGeoJSON, exportCalcCSV, importProjectJSON, importGeoJSON } from '../io'
import { exportPlanDXF, exportProfilesDXF } from '../dxf'
import { demoProject } from '../data/demo'
import { uid } from '../geo'

function Dialog({ title, onClose, children, footer }: {
  title: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <div className="dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog">
        <header>
          {title}
          <button className="btn" onClick={onClose}>✕</button>
        </header>
        <div className="body">{children}</div>
        <footer>{footer ?? <button className="btn primary" onClick={onClose}>Fechar</button>}</footer>
      </div>
    </div>
  )
}

function NumField({ label, value, onChange, step = 0.01, title }: {
  label: string; value: number; onChange: (v: number) => void; step?: number; title?: string
}) {
  return (
    <div className="field" title={title}>
      <label>{label}</label>
      <input type="number" step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </div>
  )
}

// ---------------- Criteria ----------------

export function CriteriaDialog() {
  const settings = useApp(s => s.project.settings)
  const updateSettings = useApp(s => s.updateSettings)
  const setDialog = useApp(s => s.setDialog)
  const c = settings.criteria
  const set = (patch: Partial<Criteria>) => updateSettings({ criteria: { ...c, ...patch } })

  return (
    <Dialog title="Critérios de Projeto" onClose={() => setDialog('none')}>
      <h4>Vazões e coeficientes</h4>
      <div className="grid3">
        <NumField label="Consumo per capita inicial (l/hab·dia)" value={c.waterConsumptionPc} onChange={v => set({ waterConsumptionPc: v })} step={1} />
        <NumField label="Consumo per capita final (l/hab·dia)" value={c.waterConsumptionPcEnd} onChange={v => set({ waterConsumptionPcEnd: v })} step={1} />
        <NumField label="Coeficiente de retorno C" value={c.coefficientReturnC} onChange={v => set({ coefficientReturnC: v })} />
        <NumField label="k1 — dia de maior consumo" value={c.k1Daily} onChange={v => set({ k1Daily: v })} />
        <NumField label="k2 — hora de maior consumo" value={c.k2Hourly} onChange={v => set({ k2Hourly: v })} />
        <NumField label="Taxa de infiltração (l/s·km)" value={c.intakeRate * 1000} onChange={v => set({ intakeRate: v / 1000 })} title="Aplicada por comprimento do trecho" step={0.05} />
        <NumField label="Vazão mínima de projeto (l/s)" value={c.flowMinQmin} onChange={v => set({ flowMinQmin: v })} />
      </div>
      <h4>Critérios hidráulicos</h4>
      <div className="grid3">
        <NumField label="Tensão trativa mínima (Pa)" value={c.avgTractiveForceMin} onChange={v => set({ avgTractiveForceMin: v })} />
        <NumField label="Lâmina p/ DN sugerido (%)" value={c.waterSurfaceMax} onChange={v => set({ waterSurfaceMax: v })} step={1} title="Usada no cálculo do diâmetro mínimo teórico" />
        <NumField label="Lâmina máxima admitida (%)" value={c.maxWaterLevel} onChange={v => set({ maxWaterLevel: v })} step={1} />
        <NumField label="DN mínimo (mm)" value={c.minDiameter} onChange={v => set({ minDiameter: v })} step={50} />
        <NumField label="Decl. mín DN ≤ 150 (m/m)" value={c.diameterUp150} onChange={v => set({ diameterUp150: v })} step={0.0001} />
        <NumField label="Decl. mín DN ≤ 200 (m/m)" value={c.diameterUp200} onChange={v => set({ diameterUp200: v })} step={0.0001} />
        <NumField label="Decl. mín DN ≥ 250 (m/m)" value={c.fromDiameter250} onChange={v => set({ fromDiameter250: v })} step={0.0001} />
      </div>
      <h4>Profundidades e dispositivos</h4>
      <div className="grid3">
        <NumField label="Recobrimento mín. rua (m)" value={c.coverMinStreet} onChange={v => set({ coverMinStreet: v })} />
        <NumField label="Recobrimento mín. passeio (m)" value={c.coverMinSidewalksGs} onChange={v => set({ coverMinSidewalksGs: v })} />
        <NumField label="Degrau máximo (m)" value={c.maxDrop} onChange={v => set({ maxDrop: v })} title="Acima disso requer tubo de queda (TC)" />
        <NumField label="Desnível fundo CI/PV (m)" value={c.bottomIbMh} onChange={v => set({ bottomIbMh: v })} />
        <NumField label="Degrau mínimo CI/PV p/ NA (m)" value={c.minStepIbMh} onChange={v => set({ minStepIbMh: v })} />
        <div className="field">
          <label>TL simplificado em cabeceira</label>
          <select value={c.simplifiedTlSeg} onChange={e => set({ simplifiedTlSeg: Number(e.target.value) })}>
            <option value={0}>Não</option>
            <option value={1}>Sim</option>
          </select>
        </div>
      </div>
    </Dialog>
  )
}

// ---------------- Pipes / materials / devices ----------------

export function PipesDialog() {
  const settings = useApp(s => s.project.settings)
  const updateSettings = useApp(s => s.updateSettings)
  const setDialog = useApp(s => s.setDialog)

  const setPipe = (i: number, patch: Partial<(typeof settings.pipes)[0]>) => {
    const pipes = settings.pipes.map((p, j) => (j === i ? { ...p, ...patch } : p))
    updateSettings({ pipes })
  }
  const addPipe = () => {
    const maxD = Math.max(...settings.pipes.map(p => p.diameter), 0)
    updateSettings({ pipes: [...settings.pipes, { diameter: maxD + 100, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 }] })
  }
  const removePipe = (i: number) => updateSettings({ pipes: settings.pipes.filter((_, j) => j !== i) })

  const setDevice = (i: number, patch: Partial<(typeof settings.inspectionDevices)[0]>) => {
    const inspectionDevices = settings.inspectionDevices.map((d, j) => (j === i ? { ...d, ...patch } : d))
    updateSettings({ inspectionDevices })
  }

  return (
    <Dialog title="Tubulações, Materiais e Dispositivos de Inspeção" onClose={() => setDialog('none')}>
      <h4>Tubulações disponíveis</h4>
      <table>
        <thead><tr><th>DN (mm)</th><th>Material</th><th>n Manning adotado</th><th></th></tr></thead>
        <tbody>
          {settings.pipes.sort((a, b) => a.diameter - b.diameter).map((p, i) => (
            <tr key={i}>
              <td><input type="number" step={50} value={p.diameter} onChange={e => setPipe(i, { diameter: Number(e.target.value) })} /></td>
              <td>
                <select value={p.materialId} onChange={e => setPipe(i, { materialId: Number(e.target.value) })}>
                  {settings.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </td>
              <td><input type="number" step={0.001} value={p.manningAdopted} onChange={e => setPipe(i, { manningAdopted: Number(e.target.value) })} /></td>
              <td><button className="btn danger" onClick={() => removePipe(i)}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn" style={{ marginTop: 6 }} onClick={addPipe}>+ Adicionar DN</button>

      <h4>Dispositivos de inspeção</h4>
      <table>
        <thead><tr><th>Tipo</th><th>Prof. máx (m)</th><th>DN máx (mm)</th></tr></thead>
        <tbody>
          {settings.inspectionDevices.map((d, i) => (
            <tr key={i}>
              <td><input value={d.type} onChange={e => setDevice(i, { type: e.target.value })} /></td>
              <td><input type="number" step={0.1} value={d.maxDepth} onChange={e => setDevice(i, { maxDepth: Number(e.target.value) })} /></td>
              <td><input type="number" step={50} value={d.maxDiameterSuggested} onChange={e => setDevice(i, { maxDiameterSuggested: Number(e.target.value) })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}

// ---------------- Flow params ----------------

export function FlowDialog() {
  const settings = useApp(s => s.project.settings)
  const project = useApp(s => s.project)
  const updateSettings = useApp(s => s.updateSettings)
  const applySegmentPatches = useApp(s => s.applySegmentPatches)
  const setDialog = useApp(s => s.setDialog)
  const setStatus = useApp(s => s.setStatus)
  const f = settings.flow
  const set = (patch: Partial<FlowParams>) => updateSettings({ flow: { ...f, ...patch } })

  // --- distribute by length ---
  const [distStart, setDistStart] = useState(0)
  const [distEnd, setDistEnd] = useState(0)
  const onDistribute = () => {
    const alloc = distributeByLength(project.segments, distStart, distEnd)
    const patches = new Map<string, Partial<Segment>>()
    for (const [id, v] of alloc) patches.set(id, { qeStart: v.qeStart, qeEnd: v.qeEnd })
    applySegmentPatches(patches, `Economias distribuídas por comprimento (${distStart} → ${distEnd}) em ${alloc.size} trechos.`)
    setDialog('none')
  }

  // --- import lots (Voronoi-equivalent nearest-segment assignment) ---
  const lotsRef = useRef<HTMLInputElement>(null)
  const [lotMode, setLotMode] = useState<LotMode>('economias')
  const [attrStart, setAttrStart] = useState('')
  const [attrEnd, setAttrEnd] = useState('')
  const [unitsPerFeature, setUnitsPerFeature] = useState(1)
  const [growthFactor, setGrowthFactor] = useState(1.2)
  const [maxDistance, setMaxDistance] = useState(0)
  const [replaceQe, setReplaceQe] = useState(true)

  const onImportLots = async (file: File) => {
    try {
      const summary = assignLotsToSegments(project, await file.text(), {
        mode: lotMode,
        attrStart: attrStart.trim(),
        attrEnd: attrEnd.trim(),
        unitsPerFeature,
        growthFactor,
        occupancyStart: f.occupancyRateStart,
        occupancyEnd: f.occupancyRateEnd,
        maxDistance,
      })
      const patches = new Map<string, Partial<Segment>>()
      for (const seg of project.segments) {
        const p = summary.patches.get(seg.id)
        if (lotMode === 'vazao') {
          const base = replaceQe ? 0 : 1
          patches.set(seg.id, {
            qcStart: Math.round(((base ? seg.qcStart : 0) + (p?.qcStartAdd ?? 0)) * 1000) / 1000,
            qcEnd: Math.round(((base ? seg.qcEnd : 0) + (p?.qcEndAdd ?? 0)) * 1000) / 1000,
          })
        } else {
          patches.set(seg.id, {
            qeStart: Math.round((replaceQe ? 0 : seg.qeStart) + (p?.qeStartAdd ?? 0)),
            qeEnd: Math.round((replaceQe ? 0 : seg.qeEnd) + (p?.qeEndAdd ?? 0)),
          })
        }
      }
      applySegmentPatches(patches,
        `Lotes atribuídos aos trechos mais próximos: ${summary.featuresAssigned}/${summary.featuresTotal} feições utilizadas.`)
      setDialog('none')
    } catch (e: any) {
      setStatus(`Erro ao importar lotes: ${e.message}`)
    }
  }

  return (
    <Dialog title="Vazões — Parâmetros e Distribuição" onClose={() => setDialog('none')}>
      <h4>Parâmetros gerais</h4>
      <div className="grid2">
        <NumField label="Taxa de ocupação inicial (hab/econ)" value={f.occupancyRateStart} onChange={v => set({ occupancyRateStart: v })} step={0.1} />
        <NumField label="Taxa de ocupação final (hab/econ)" value={f.occupancyRateEnd} onChange={v => set({ occupancyRateEnd: v })} step={0.1} />
        <div className="field">
          <label>Contribuição linear distribuída (população)</label>
          <select value={f.contributionSewage ? 1 : 0} onChange={e => set({ contributionSewage: e.target.value === '1' })}>
            <option value={0}>Desativada</option>
            <option value={1}>Ativada</option>
          </select>
        </div>
        <div />
        {f.contributionSewage && <>
          <NumField label="População início de plano (hab)" value={f.beginningPopulation} onChange={v => set({ beginningPopulation: v })} step={1} />
          <NumField label="População fim de plano (hab)" value={f.finalPopulation} onChange={v => set({ finalPopulation: v })} step={1} />
        </>}
      </div>

      <h4>Distribuir economias por comprimento</h4>
      <p style={{ color: 'var(--text-dim)', margin: '4px 0 8px', fontSize: 12 }}>
        Reparte um total de economias entre todos os trechos, proporcionalmente ao comprimento
        (sobrescreve o QE atual dos trechos).
      </p>
      <div className="grid3">
        <NumField label="Total de economias — início" value={distStart} onChange={setDistStart} step={1} />
        <NumField label="Total de economias — fim" value={distEnd} onChange={setDistEnd} step={1} />
        <div className="field" style={{ display: 'flex', alignItems: 'flex-end' }}>
          <button className="btn primary" style={{ width: '100%' }} disabled={project.segments.length === 0 || (distStart <= 0 && distEnd <= 0)} onClick={onDistribute}>
            Distribuir
          </button>
        </div>
      </div>

      <h4>Importar lotes / ligações (GeoJSON) — atribuição ao trecho mais próximo</h4>
      <p style={{ color: 'var(--text-dim)', margin: '4px 0 8px', fontSize: 12 }}>
        Equivalente à ferramenta de vazões por polígonos de Voronoi do RedBasica: cada lote
        (ponto ou polígono) é atribuído ao trecho mais próximo e suas economias/população/vazão
        são acumuladas no trecho.
      </p>
      <div className="grid3">
        <div className="field">
          <label>Método</label>
          <select value={lotMode} onChange={e => setLotMode(e.target.value as LotMode)}>
            <option value="economias">Economias / ligações → QE</option>
            <option value="populacao">População → QE (÷ tx. ocupação)</option>
            <option value="vazao">Vazão (l/s) → Qc concentrada</option>
          </select>
        </div>
        <div className="field">
          <label>Atributo valor inicial (vazio = 1/feição)</label>
          <input value={attrStart} onChange={e => setAttrStart(e.target.value)} placeholder="ex.: economias" />
        </div>
        <div className="field">
          <label>Atributo valor final (vazio = inicial × cresc.)</label>
          <input value={attrEnd} onChange={e => setAttrEnd(e.target.value)} placeholder="ex.: econ_fim" />
        </div>
        <NumField label="Unidades por feição (sem atributo)" value={unitsPerFeature} onChange={setUnitsPerFeature} step={1} />
        <NumField label="Fator de crescimento início→fim" value={growthFactor} onChange={setGrowthFactor} step={0.05} />
        <NumField label="Distância máxima ao trecho (m, 0 = ∞)" value={maxDistance} onChange={setMaxDistance} step={10} />
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 4 }}>
        <label style={{ color: 'var(--text-dim)', fontSize: 12, display: 'flex', gap: 5, alignItems: 'center' }}>
          <input type="checkbox" checked={replaceQe} onChange={e => setReplaceQe(e.target.checked)} />
          Sobrescrever valores atuais (desmarcado = somar)
        </label>
        <button className="btn primary" disabled={project.segments.length === 0} onClick={() => lotsRef.current?.click()}>
          ⭱ Selecionar arquivo de lotes…
        </button>
      </div>
      <input ref={lotsRef} type="file" accept=".json,.geojson" hidden
        onChange={e => { const file = e.target.files?.[0]; if (file) onImportLots(file); e.currentTarget.value = '' }} />
    </Dialog>
  )
}

// ---------------- Project (meta + import/export) ----------------

export function ProjectDialog() {
  const project = useApp(s => s.project)
  const calc = useApp(s => s.calc)
  const updateProjectMeta = useApp(s => s.updateProjectMeta)
  const setDialog = useApp(s => s.setDialog)
  const loadProject = useApp(s => s.loadProject)
  const newProjectAction = useApp(s => s.newProjectAction)
  const setStatus = useApp(s => s.setStatus)
  const fileRef = useRef<HTMLInputElement>(null)
  const geoRef = useRef<HTMLInputElement>(null)

  const onImportProject = async (file: File) => {
    try {
      loadProject(importProjectJSON(await file.text()))
      setDialog('none')
    } catch (e: any) {
      setStatus(`Erro ao importar: ${e.message}`)
    }
  }
  const onImportGeo = async (file: File) => {
    try {
      const { nodes, segments } = importGeoJSON(await file.text())
      if (nodes.length === 0) { setStatus('GeoJSON sem feições válidas.'); return }
      loadProject({
        ...project,
        id: uid('prj'),
        name: file.name.replace(/\.(geo)?json$/i, ''),
        nodes,
        segments,
      })
      setDialog('none')
      setStatus(`Importados ${nodes.length} nós e ${segments.length} trechos. Informe as cotas do terreno e as economias.`)
    } catch (e: any) {
      setStatus(`Erro ao importar GeoJSON: ${e.message}`)
    }
  }

  return (
    <Dialog title="Projeto" onClose={() => setDialog('none')}>
      <div className="field">
        <label>Nome do projeto</label>
        <input value={project.name} onChange={e => updateProjectMeta({ name: e.target.value })} />
      </div>
      <div className="field">
        <label>Descrição</label>
        <input value={project.description} onChange={e => updateProjectMeta({ description: e.target.value })} />
      </div>
      <h4>Arquivo</h4>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => { newProjectAction(); setDialog('none') }}>🗋 Novo projeto</button>
        <button className="btn" onClick={() => exportProjectJSON(project)}>⭳ Salvar projeto (.json)</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>⭱ Abrir projeto (.json)</button>
        <button className="btn" onClick={() => { loadProject(demoProject()); setDialog('none') }}>★ Carregar exemplo</button>
      </div>
      <h4>Intercâmbio</h4>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => exportGeoJSON(project, calc)}>⭳ Exportar GeoJSON (rede + resultados)</button>
        <button className="btn" onClick={() => geoRef.current?.click()}>⭱ Importar GeoJSON (traçado)</button>
        <button className="btn" disabled={!calc || calc.results.size === 0} onClick={() => calc && exportCalcCSV(project, calc)}>
          ⭳ Exportar planilha (CSV)
        </button>
        <button className="btn" disabled={!calc || calc.results.size === 0} onClick={() => calc && exportXlsx(project, calc)}
          title="Excel com 4 abas: Planilha de Cálculo, Contribuições, Nós e Resumo">
          ⭳ Exportar planilha (XLSX)
        </button>
        <button className="btn" disabled={!calc || calc.results.size === 0} onClick={() => calc && exportSwmmInp(project, calc)}
          title="Modelo EPA SWMM 5: junções, exutório, condutos circulares, vazões de projeto">
          ⭳ Exportar SWMM (.inp)
        </button>
      </div>
      <h4>CAD (DXF)</h4>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" disabled={project.nodes.length === 0}
          onClick={() => exportPlanDXF(project, calc)}
          title="Planta da rede em metros: trechos, nós, setas de fluxo, rótulos com DN/declividade e cotas">
          ⭳ Planta da rede (.dxf)
        </button>
        <button className="btn" disabled={!calc || calc.results.size === 0}
          onClick={() => calc && exportProfilesDXF(project, calc, { exaggeration: 10 })}
          title="Perfis longitudinais de todos os coletores: terreno, coletor, NA, PVs, cotas e anotações (exagero vertical 10×)">
          ⭳ Perfis longitudinais (.dxf)
        </button>
      </div>
      <p style={{ color: 'var(--text-dim)', fontSize: 12, marginBottom: 0 }}>
        DXF R12 em metros, com camadas separadas (trechos, nós, textos, terreno, coletor, NA) —
        compatível com AutoCAD, BricsCAD, QGIS e LibreCAD. Calcule a rede antes de exportar para
        incluir DN, declividades e profundidades nos rótulos.
      </p>
      <p style={{ color: 'var(--text-dim)', fontSize: 12 }}>
        O projeto também é salvo automaticamente no navegador (localStorage) a cada alteração.
      </p>
      <input ref={fileRef} type="file" accept=".json" hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) onImportProject(f); e.currentTarget.value = '' }} />
      <input ref={geoRef} type="file" accept=".json,.geojson" hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) onImportGeo(f); e.currentTarget.value = '' }} />
    </Dialog>
  )
}

// ---------------- Help ----------------

export function HelpDialog() {
  const setDialog = useApp(s => s.setDialog)
  return (
    <Dialog title="Sobre / Ajuda" onClose={() => setDialog('none')}>
      <p><b>SaniWeb</b> — plataforma web para traçado e dimensionamento de redes coletoras de esgoto,
        com motor de cálculo portado do plugin QGIS <b>saniHUB RedBasica</b> (EL-BID), incluindo
        metodologia de redes condominiais.</p>
      <h4>Metodologia</h4>
      <ul style={{ lineHeight: 1.7 }}>
        <li>Vazões por trecho: economias × taxa de ocupação × consumo per capita × C / 86400, com k1/k2 e infiltração acumulada; piso na vazão mínima (NBR 9649).</li>
        <li>Hidráulica de seção circular parcialmente cheia por Manning, com solução iterativa do ângulo molhado θ.</li>
        <li>Verificações: lâmina máxima (y/D), tensão trativa mínima, velocidade crítica, declividades mínimas, recobrimentos e degraus.</li>
        <li><b>DN Crescente</b>: aumenta diâmetros iterativamente até atender a lâmina máxima, sem reduzir DN para jusante.</li>
        <li><b>Ajustar NA</b>: aprofunda trechos para compatibilizar as linhas d'água nas junções.</li>
        <li><b>Declividade mínima</b> / <b>Escavação mínima</b>: alterna entre menor declividade (menos escavação a jusante) e recobrimento mínimo.</li>
      </ul>
      <h4>Atalhos</h4>
      <ul style={{ lineHeight: 1.7 }}>
        <li><b>Esc</b> — encerra o desenho do coletor / limpa seleção</li>
        <li>Duplo clique nas células sublinhadas da tabela para editar valores</li>
      </ul>
      <p style={{ color: 'var(--text-dim)' }}>Referência: <a style={{ color: 'var(--accent-2)' }} href="https://github.com/EL-BID/red_basica" target="_blank" rel="noreferrer">github.com/EL-BID/red_basica</a></p>
    </Dialog>
  )
}
