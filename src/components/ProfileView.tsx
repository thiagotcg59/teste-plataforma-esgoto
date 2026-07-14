import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import type { SegResult } from '../types'
import { exportProfilesDXF } from '../dxf'

/**
 * Interactive longitudinal profile:
 *  - wheel / buttons zoom (horizontal), vertical exaggeration slider
 *  - drag the invert handles (PVs) to force depths; double-click resets to automatic
 *  - click a segment to select it (syncs with the map/table/inspector)
 *  - demand band under the chart: editable QE / Qc per segment + resulting design flow
 */
export default function ProfileView() {
  const calc = useApp(s => s.calc)
  const project = useApp(s => s.project)
  const selectedSegId = useApp(s => s.selectedSegId)
  const select = useApp(s => s.select)
  const updateSegment = useApp(s => s.updateSegment)
  const setStatus = useApp(s => s.setStatus)

  const [collector, setCollector] = useState(1)
  const [exag, setExag] = useState(10)
  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<{ segId: string; end: 'up' | 'down'; elev: number; depth: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const collectors = useMemo(() => {
    if (!calc) return []
    const set = new Set<number>()
    for (const r of calc.results.values()) set.add(r.collectorNumber)
    return [...set].sort((a, b) => a - b)
  }, [calc])

  // wheel zoom (non-passive listener so preventDefault works)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.shiftKey) return // plain wheel keeps scrolling
      e.preventDefault()
      const ratio = e.deltaY < 0 ? 1.2 : 1 / 1.2
      const cx = e.clientX - el.getBoundingClientRect().left
      const before = el.scrollLeft + cx
      setZoom(z => Math.min(Math.max(z * ratio, 0.3), 20))
      requestAnimationFrame(() => { el.scrollLeft = before * ratio - cx })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  if (!calc || calc.results.size === 0) {
    return <div className="empty-note">Calcule a rede para visualizar o <b>perfil longitudinal</b> de cada coletor.</div>
  }

  const chain: SegResult[] = [...calc.results.values()]
    .filter(r => r.collectorNumber === collector)
    .sort((a, b) => a.segIndexInCollector - b.segIndexInCollector)
  if (chain.length === 0) return <div className="empty-note">Coletor sem trechos.</div>

  const nodeName = (id: string) => project.nodes.find(n => n.id === id)?.name ?? ''
  const segOf = (id: string) => project.segments.find(s => s.id === id)

  // ---- stations & scales ----
  let xAcc = 0
  const stations = chain.map(r => {
    const st = { r, x0: xAcc, x1: xAcc + r.extension }
    xAcc += r.extension
    return st
  })
  const totalL = xAcc

  // note: the drag preview elevation is intentionally NOT included here — the
  // vertical scale must stay frozen while dragging, or the handle would jitter
  const elevs: number[] = []
  for (const s of stations) elevs.push(s.r.elTerrUp, s.r.elTerrDown, s.r.elColUp, s.r.elColDown)
  const minE = Math.min(...elevs) - 1
  const maxE = Math.max(...elevs) + 1

  const PH = 340                       // profile plot height
  const H = PH + 26
  const mL = 84, mR = 30, mT = 24, mB = 40

  const pxV = (PH - mT - mB) / Math.max(maxE - minE, 0.1)
  const pxH = (pxV / Math.max(exag, 1)) * zoom
  const W = Math.max(wrapRef.current?.clientWidth ?? 760, mL + mR + totalL * pxH)
  const sx = (d: number) => mL + d * ((W - mL - mR) / Math.max(totalL, 1))
  const sy = (e: number) => mT + (1 - (e - minE) / Math.max(maxE - minE, 0.1)) * (PH - mT - mB)
  const eFromY = (y: number) => minE + (1 - (y - mT) / (PH - mT - mB)) * (maxE - minE)

  // ---- depth drag ----
  const startDrag = (e: React.PointerEvent, segId: string, end: 'up' | 'down') => {
    e.preventDefault()
    e.stopPropagation()
    const svg = svgRef.current!
    const seg = segOf(segId)!
    const r = calc.results.get(segId)!
    const terr = end === 'up' ? r.elTerrUp : r.elTerrDown
    const move = (ev: PointerEvent) => {
      const rect = svg.getBoundingClientRect()
      const elev = eFromY(ev.clientY - rect.top)
      const depth = Math.min(Math.max(terr - elev, 0.3), 15)
      setDrag({ segId, end, elev: terr - depth, depth })
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      const rect = svg.getBoundingClientRect()
      const elev = eFromY(ev.clientY - rect.top)
      const depth = Math.round(Math.min(Math.max(terr - elev, 0.3), 15) * 100) / 100
      setDrag(null)
      if (end === 'up') updateSegment(seg.id, { forceDepthUp: depth })
      else updateSegment(seg.id, { forceDepthDown: depth })
      setStatus(`Profundidade ${end === 'up' ? 'de montante' : 'de jusante'} do trecho ${r.colSeg} forçada em ${depth.toFixed(2)} m — duplo clique no ponto restaura o automático.`)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const resetDepth = (segId: string, end: 'up' | 'down') => {
    const r = calc.results.get(segId)!
    if (end === 'up') updateSegment(segId, { forceDepthUp: null })
    else updateSegment(segId, { forceDepthDown: null })
    setStatus(`Profundidade ${end === 'up' ? 'de montante' : 'de jusante'} do trecho ${r.colSeg} restaurada para automática.`)
  }

  // grid lines
  const gridStep = (maxE - minE) > 20 ? 5 : (maxE - minE) > 8 ? 2 : 1
  const gridLines: number[] = []
  for (let e = Math.ceil(minE / gridStep) * gridStep; e <= maxE; e += gridStep) gridLines.push(e)

  const fitZoom = () => {
    const el = wrapRef.current
    if (!el) return
    setZoom(z => {
      const wNow = mL + mR + totalL * ((pxV / Math.max(exag, 1)) * z)
      return Math.min(Math.max(z * (el.clientWidth / wNow), 0.3), 20)
    })
  }

  return (
    <div className="profile-wrap">
      <div className="profile-toolbar">
        <label>Coletor</label>
        <select value={collector} onChange={e => { setCollector(Number(e.target.value)); select(null, null) }}>
          {collectors.map(c => <option key={c} value={c}>Coletor {c}</option>)}
        </select>
        <label style={{ marginLeft: 8 }}>Exagero vertical {exag}×</label>
        <input type="range" min={1} max={30} value={exag} onChange={e => setExag(Number(e.target.value))} />
        <div className="action-group" style={{ marginLeft: 8 }}>
          <button className="btn" title="Menos zoom horizontal" onClick={() => setZoom(z => Math.max(z / 1.3, 0.3))}>−</button>
          <button className="btn" title="Ajustar à janela" onClick={fitZoom}>⤢</button>
          <button className="btn" title="Mais zoom horizontal (ou Ctrl+roda do mouse)" onClick={() => setZoom(z => Math.min(z * 1.3, 20))}>+</button>
        </div>
        <span style={{ color: 'var(--text-faint)', marginLeft: 'auto', fontSize: 11.5 }}>
          {totalL.toFixed(1)} m · {chain.length} trecho(s) · arraste os pontos do coletor p/ forçar profundidade
        </span>
        <button className="btn outline" title="Exporta este coletor em DXF com o exagero vertical atual"
          onClick={() => exportProfilesDXF(project, calc, { exaggeration: exag, collector })}>⭳ DXF</button>
        <button className="btn outline" title="Exporta todos os coletores em um único DXF"
          onClick={() => exportProfilesDXF(project, calc, { exaggeration: exag })}>⭳ DXF (todos)</button>
      </div>

      <div className="profile-svg-wrap" ref={wrapRef}>
        <svg ref={svgRef} width={W} height={H} style={{ display: 'block' }}>
          {/* elevation grid */}
          {gridLines.map(e => (
            <g key={e}>
              <line x1={mL} y1={sy(e)} x2={W - mR} y2={sy(e)} stroke="rgba(148,163,184,.09)" strokeWidth={1} />
              <text x={mL - 6} y={sy(e) + 3} fill="#64748b" fontSize={9} textAnchor="end">{e.toFixed(0)}</text>
            </g>
          ))}

          {/* terrain */}
          <polyline
            points={[`${sx(0)},${sy(stations[0].r.elTerrUp)}`, ...stations.map(s => `${sx(s.x1)},${sy(s.r.elTerrDown)}`)].join(' ')}
            fill="none" stroke="#84cc16" strokeWidth={1.5} strokeDasharray="6 3"
          />

          {/* segments */}
          {stations.map(({ r, x0, x1 }) => {
            const seg = segOf(r.segId)
            const isSel = selectedSegId === r.segId
            const hasErr = r.errors.length > 0
            const color = isSel ? '#fde047' : hasErr ? '#f87171' : r.warnings.length ? '#fbbf24' : '#22d3ee'
            const yUp = drag?.segId === r.segId && drag.end === 'up' ? drag.elev : r.elColUp
            const yDown = drag?.segId === r.segId && drag.end === 'down' ? drag.elev : r.elColDown
            const na = Math.max(r.waterLevelY, 0)
            return (
              <g key={r.segId}>
                {/* water level */}
                <polygon
                  points={`${sx(x0)},${sy(yUp + na)} ${sx(x1)},${sy(yDown + na)} ${sx(x1)},${sy(yDown)} ${sx(x0)},${sy(yUp)}`}
                  fill="rgba(34,211,238,.16)" stroke="none"
                />
                {/* clickable halo + pipe */}
                <line x1={sx(x0)} y1={sy(yUp)} x2={sx(x1)} y2={sy(yDown)} stroke="transparent" strokeWidth={14}
                  style={{ cursor: 'pointer' }} onClick={() => select(null, isSel ? null : r.segId)}>
                  <title>Trecho {r.colSeg} — clique para selecionar/editar no painel de propriedades</title>
                </line>
                <line x1={sx(x0)} y1={sy(yUp)} x2={sx(x1)} y2={sy(yDown)} stroke={color} strokeWidth={isSel ? 3.5 : 2} pointerEvents="none" />
                <line x1={sx(x0)} y1={sy(yUp + r.adoptedDiameter / 1000)} x2={sx(x1)} y2={sy(yDown + r.adoptedDiameter / 1000)}
                  stroke={color} strokeWidth={1} opacity={0.55} pointerEvents="none" />
                {/* forced-depth badges */}
                {seg?.forceDepthUp != null && (
                  <text x={sx(x0) + 4} y={sy(yUp) - 5} fill="#c084fc" fontSize={8.5}>🔒{seg.forceDepthUp.toFixed(2)}</text>
                )}
                {seg?.forceDepthDown != null && (
                  <text x={sx(x1) - 4} y={sy(yDown) - 5} fill="#c084fc" fontSize={8.5} textAnchor="end">🔒{seg.forceDepthDown.toFixed(2)}</text>
                )}
                {/* invert handles: upstream for every segment, downstream only on the last */}
                <circle cx={sx(x0)} cy={sy(yUp)} r={5.5} fill="#0a0f16" stroke={color} strokeWidth={2}
                  style={{ cursor: 'ns-resize' }}
                  onPointerDown={e => startDrag(e, r.segId, 'up')}
                  onDoubleClick={() => resetDepth(r.segId, 'up')}>
                  <title>Arraste para forçar a profundidade de montante · duplo clique restaura automático</title>
                </circle>
              </g>
            )
          })}
          {(() => {
            const last = stations[stations.length - 1]
            const yD = drag?.segId === last.r.segId && drag.end === 'down' ? drag.elev : last.r.elColDown
            return (
              <circle cx={sx(last.x1)} cy={sy(yD)} r={5.5} fill="#0a0f16" stroke="#22d3ee" strokeWidth={2}
                style={{ cursor: 'ns-resize' }}
                onPointerDown={e => startDrag(e, last.r.segId, 'down')}
                onDoubleClick={() => resetDepth(last.r.segId, 'down')}>
                <title>Arraste para forçar a profundidade de jusante · duplo clique restaura automático</title>
              </circle>
            )
          })()}

          {/* drag tooltip */}
          {drag && (() => {
            const st = stations.find(s => s.r.segId === drag.segId)!
            const x = drag.end === 'up' ? sx(st.x0) : sx(st.x1)
            return (
              <g pointerEvents="none">
                <rect x={x + 8} y={sy(drag.elev) - 24} width={104} height={18} rx={4} fill="rgba(10,15,22,.92)" stroke="#22d3ee" strokeWidth={1} />
                <text x={x + 14} y={sy(drag.elev) - 11} fill="#22d3ee" fontSize={10} fontWeight={700}>
                  h = {drag.depth.toFixed(2)} m
                </text>
              </g>
            )
          })()}

          {/* node verticals + labels */}
          {stations.map(({ r, x0 }) => (
            <g key={`n${r.segId}`} pointerEvents="none">
              <line x1={sx(x0)} y1={sy(r.elTerrUp)} x2={sx(x0)} y2={sy(r.elColUp)} stroke="#e2e8f0" strokeWidth={1} opacity={.7} />
              <text x={sx(x0)} y={sy(r.elTerrUp) - 14} fill="#e2e8f0" fontSize={9} textAnchor="middle" fontWeight={700}>{nodeName(r.nodeUp)}</text>
              <text x={sx(x0)} y={sy(r.elTerrUp) - 5} fill="#8b9bb0" fontSize={8} textAnchor="middle">
                {r.inspectionTypeUp} · h={r.depthUp.toFixed(2)}
              </text>
            </g>
          ))}
          {(() => {
            const last = stations[stations.length - 1]
            return (
              <g pointerEvents="none">
                <line x1={sx(last.x1)} y1={sy(last.r.elTerrDown)} x2={sx(last.x1)} y2={sy(last.r.elColDown)} stroke="#e2e8f0" strokeWidth={1} opacity={.7} />
                <text x={sx(last.x1)} y={sy(last.r.elTerrDown) - 14} fill="#e2e8f0" fontSize={9} textAnchor="middle" fontWeight={700}>{nodeName(last.r.nodeDown)}</text>
                <text x={sx(last.x1)} y={sy(last.r.elTerrDown) - 5} fill="#8b9bb0" fontSize={8} textAnchor="middle">
                  {last.r.inspectionTypeDown} · h={last.r.depthDown.toFixed(2)}
                </text>
              </g>
            )
          })()}

          {/* station axis */}
          {stations.map(({ r, x0 }) => (
            <text key={`s${r.segId}`} x={sx(x0)} y={PH + 8} fill="#64748b" fontSize={8.5} textAnchor="middle">{x0.toFixed(0)}</text>
          ))}
          <text x={sx(totalL)} y={PH + 8} fill="#64748b" fontSize={8.5} textAnchor="middle">{totalL.toFixed(0)}</text>

          {/* legend */}
          <g transform={`translate(${mL + 6}, ${mT - 8})`} fontSize={9}>
            <line x1={0} y1={0} x2={22} y2={0} stroke="#84cc16" strokeDasharray="6 3" strokeWidth={1.5} />
            <text x={26} y={3} fill="#8b9bb0">Terreno</text>
            <line x1={82} y1={0} x2={104} y2={0} stroke="#22d3ee" strokeWidth={2} />
            <text x={108} y={3} fill="#8b9bb0">Coletor</text>
            <rect x={162} y={-5} width={22} height={9} fill="rgba(34,211,238,.16)" />
            <text x={188} y={3} fill="#8b9bb0">Lâmina (NA)</text>
            <circle cx={268} cy={0} r={4.5} fill="#0a0f16" stroke="#22d3ee" strokeWidth={2} />
            <text x={278} y={3} fill="#8b9bb0">arraste = forçar profundidade</text>
          </g>
        </svg>
      </div>
    </div>
  )
}
