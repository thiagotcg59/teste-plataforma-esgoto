import { useEffect, useRef, useState } from 'react'
import { useApp } from './store'
import MapEditor from './components/MapEditor'
import Inspector from './components/Inspector'
import CalcTable from './components/CalcTable'
import FlowsTable from './components/FlowsTable'
import ProfileView from './components/ProfileView'
import Report from './components/Report'
import { CriteriaDialog, PipesDialog, FlowDialog, ProjectDialog, HelpDialog } from './components/Dialogs'
import { fetchElevations, looksFlat } from './elevation'
import { demoProject } from './data/demo'

export default function App() {
  const project = useApp(s => s.project)
  const calc = useApp(s => s.calc)
  const dialog = useApp(s => s.dialog)
  const setDialog = useApp(s => s.setDialog)
  const bottomTab = useApp(s => s.bottomTab)
  const setBottomTab = useApp(s => s.setBottomTab)
  const statusMsg = useApp(s => s.statusMsg)
  const loadProject = useApp(s => s.loadProject)
  const setTool = useApp(s => s.setTool)

  const runCalculate = useApp(s => s.runCalculate)
  const runCalculateDN = useApp(s => s.runCalculateDN)
  const runGrowDN = useApp(s => s.runGrowDN)
  const runAdjustNA = useApp(s => s.runAdjustNA)
  const runMinSlope = useApp(s => s.runMinSlope)
  const runMinExcavation = useApp(s => s.runMinExcavation)
  const runResetNA = useApp(s => s.runResetNA)
  const runClearDiameters = useApp(s => s.runClearDiameters)

  const applyElevations = useApp(s => s.applyElevations)
  const setStatus = useApp(s => s.setStatus)
  const [fetchingElev, setFetchingElev] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // dock height with drag-to-resize
  const [dockH, setDockH] = useState(310)
  const [collapsed, setCollapsed] = useState(false)
  const dragRef = useRef<{ startY: number; startH: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!dragRef.current) return
      const dh = dragRef.current.startY - e.clientY
      setDockH(Math.min(Math.max(dragRef.current.startH + dh, 140), window.innerHeight * 0.72))
    }
    const up = () => { dragRef.current = null; setDragging(false) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [])

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [])

  const onFetchElevations = async () => {
    if (fetchingElev || project.nodes.length === 0) return
    setFetchingElev(true)
    setStatus('Consultando modelo digital de elevação (SRTM)…')
    try {
      const { elevations, provider, lowPrecision } = await fetchElevations(project.nodes, (_pct, msg) => setStatus(msg))
      if (elevations.size === 0) {
        setStatus('Nenhuma cota retornada pelo serviço de elevação.')
      } else {
        applyElevations(elevations)
        if (lowPrecision || looksFlat(elevations)) {
          setStatus(`Cotas obtidas via ${provider}, mas com pouca variação entre nós próximos (grade de ~30 m). ` +
            'Para projeto executivo, refine as cotas manualmente com dados de levantamento topográfico.')
        } else {
          setStatus(`Cotas do terreno atualizadas em ${elevations.size} nó(s) — ${provider}.`)
        }
      }
    } catch (e: any) {
      setStatus(`Erro ao obter cotas: ${e.message}`)
    } finally {
      setFetchingElev(false)
    }
  }

  const hasNetwork = project.segments.length > 0
  const isEmpty = project.nodes.length === 0
  const totalL = project.segments.reduce((s, x) => s + (x.lengthOverride ?? x.length), 0)
  const results = calc ? [...calc.results.values()] : []
  const nErr = results.reduce((n, r) => n + r.errors.length, 0)
  const nWarn = results.reduce((n, r) => n + r.warnings.length, 0)
  const qMax = results.length ? Math.max(...results.map(r => r.prjFlowRateQmax)) : 0
  const hMax = results.length ? Math.max(...results.map(r => Math.max(r.depthUp, r.depthDown))) : 0

  const pill = !calc || results.length === 0
    ? { cls: 'idle', txt: 'não calculado' }
    : nErr > 0 ? { cls: 'err', txt: `${nErr} erro${nErr > 1 ? 's' : ''}` }
    : nWarn > 0 ? { cls: 'warn', txt: `${nWarn} aviso${nWarn > 1 ? 's' : ''}` }
    : { cls: 'ok', txt: 'conforme' }

  const menuItem = (label: string, hint: string, fn: () => void, disabled = false) => (
    <button className="mi" disabled={disabled} onClick={() => { setMenuOpen(false); fn() }}>
      {label}<small>{hint}</small>
    </button>
  )

  return (
    <div className="app">
      {/* ============ Top bar ============ */}
      <header className="topbar">
        <div className="brand">
          <div className="logo">◈</div>
          <div className="brand-text">SaniWeb<small>redes de esgoto</small></div>
        </div>
        <button className="proj-btn" onClick={() => setDialog('project')} title="Projeto: novo, abrir, salvar, importar, exportar">
          <span className="pname">{project.name}</span><span className="chev">▼</span>
        </button>

        <div className="tb-sep" />

        <div className="action-group">
          <button className="btn primary" disabled={!hasNetwork} onClick={runCalculate} title="Executa o cálculo completo com os diâmetros atuais">▶ Calcular</button>
          <button className="btn" disabled={!hasNetwork} onClick={runGrowDN} title="Dimensiona os diâmetros iterativamente, sem reduzir DN para jusante (recomendado)">DN Crescente</button>
          <button className="btn" disabled={!hasNetwork} onClick={() => runAdjustNA(10)} title="Compatibiliza as linhas d'água (NA) nas junções">Ajustar NA</button>
          <div className="menu-wrap" ref={menuRef}>
            <button className="btn" disabled={!hasNetwork} onClick={() => setMenuOpen(!menuOpen)} title="Mais operações de cálculo">⋯</button>
            {menuOpen && (
              <div className="menu">
                <div className="m-title">Dimensionamento</div>
                {menuItem('DN Calculado', 'adota o DN sugerido', runCalculateDN, !hasNetwork)}
                <div className="m-title">Otimização de escavação</div>
                {menuItem('Declividade mínima', 'menos escavação a jusante', runMinSlope, !hasNetwork)}
                {menuItem('Escavação mínima', 'recobrimento mínimo', runMinExcavation, !hasNetwork)}
                <div className="m-sep" />
                {menuItem('↺ Resetar ajustes de NA', '', runResetNA, !hasNetwork)}
                {menuItem('↺ Resetar diâmetros', 'volta ao DN mínimo', runClearDiameters, !hasNetwork)}
              </div>
            )}
          </div>
        </div>

        <div className="tb-sep" />

        <button className="btn" onClick={() => setDialog('criteria')} title="Critérios de projeto (NBR 9649 / condominial)">⚙ Critérios</button>
        <button className="btn" onClick={() => setDialog('pipes')} title="Tubulações, materiais e dispositivos de inspeção">◎ Tubos</button>
        <button className="btn" onClick={() => setDialog('flow')} title="Parâmetros e distribuição de vazões">≋ Vazões</button>
        <button className="btn" disabled={isEmpty || fetchingElev} onClick={onFetchElevations}
          title="Busca as cotas do terreno de todos os nós no modelo digital de elevação (SRTM 30m)">
          {fetchingElev ? '⏳ Cotas…' : '⛰ Cotas'}
        </button>

        <div className="tb-spacer" />

        <div className={`status-pill ${pill.cls}`}><span className="dot" />{pill.txt}</div>
        <button className="btn" onClick={() => setDialog('help')} title="Sobre / metodologia / atalhos">?</button>
      </header>

      {/* ============ Workspace ============ */}
      <div className="workspace">
        <div className="canvas-area">
          <MapEditor />
          <Inspector />
          {isEmpty && (
            <div className="empty-overlay">
              <div className="empty-card">
                <div className="big">🚰</div>
                <h2>Comece a modelar sua rede</h2>
                <p>
                  Desenhe os coletores diretamente no mapa com a ferramenta <b>Coletor</b> (sempre de
                  montante para jusante), busque as cotas do terreno com <b>⛰ Cotas</b> e informe as
                  economias de cada trecho. Ou carregue um exemplo pronto para explorar a plataforma.
                </p>
                <div className="row">
                  <button className="btn primary" onClick={() => loadProject(demoProject())}>★ Carregar exemplo</button>
                  <button className="btn outline" onClick={() => setTool('drawSegment')}>↘ Desenhar coletor</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ============ Dock ============ */}
        <div className="dock" style={{ height: collapsed ? 40 : dockH }}>
          {!collapsed && (
            <div
              className={`dock-resize ${dragging ? 'dragging' : ''}`}
              onPointerDown={e => { dragRef.current = { startY: e.clientY, startH: dockH }; setDragging(true) }}
            />
          )}
          <div className="dock-tabs">
            <button className={`tab ${bottomTab === 'table' ? 'active' : ''}`} onClick={() => { setBottomTab('table'); setCollapsed(false) }}>▤ Planilha</button>
            <button className={`tab ${bottomTab === 'flows' ? 'active' : ''}`} onClick={() => { setBottomTab('flows'); setCollapsed(false) }}>≋ Contribuições</button>
            <button className={`tab ${bottomTab === 'profile' ? 'active' : ''}`} onClick={() => { setBottomTab('profile'); setCollapsed(false) }}>⛰ Perfil</button>
            <button className={`tab ${bottomTab === 'report' ? 'active' : ''}`} onClick={() => { setBottomTab('report'); setCollapsed(false) }}>▦ Relatório</button>
            <div className="kpis">
              <span className="kpi">trechos <b>{project.segments.length}</b></span>
              <span className="kpi">extensão <b>{totalL >= 1000 ? (totalL / 1000).toFixed(2) + ' km' : totalL.toFixed(0) + ' m'}</b></span>
              {qMax > 0 && <span className="kpi">Qmax <b>{qMax.toFixed(1)} l/s</b></span>}
              {hMax > 0 && <span className="kpi">prof. máx <b>{hMax.toFixed(2)} m</b></span>}
              <button className="btn" onClick={() => setCollapsed(!collapsed)} title={collapsed ? 'Expandir painel' : 'Recolher painel'}>
                {collapsed ? '▲' : '▼'}
              </button>
            </div>
          </div>
          {!collapsed && (
            <div className="dock-body">
              {bottomTab === 'table' && <CalcTable />}
              {bottomTab === 'flows' && <FlowsTable />}
              {bottomTab === 'profile' && <ProfileView />}
              {bottomTab === 'report' && <Report />}
            </div>
          )}
        </div>
      </div>

      {/* ============ Status bar ============ */}
      <footer className="statusbar">
        <span className="msg">{statusMsg}</span>
        <span className="stat">Nós <b>{project.nodes.length}</b></span>
        <span className="stat">Trechos <b>{project.segments.length}</b></span>
      </footer>

      {dialog === 'criteria' && <CriteriaDialog />}
      {dialog === 'pipes' && <PipesDialog />}
      {dialog === 'flow' && <FlowDialog />}
      {dialog === 'project' && <ProjectDialog />}
      {dialog === 'help' && <HelpDialog />}
    </div>
  )
}
