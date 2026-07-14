import { useState } from 'react'
import { useApp } from '../store'
import type { SegResult } from '../types'
import { fmt } from '../geo'

/** Editable spreadsheet-like view of all computed segments (the RedBasica main table) */
export default function CalcTable() {
  const calc = useApp(s => s.calc)
  const project = useApp(s => s.project)
  const selectedSegId = useApp(s => s.selectedSegId)
  const select = useApp(s => s.select)
  const updateSegment = useApp(s => s.updateSegment)
  const [editing, setEditing] = useState<{ segId: string; field: string } | null>(null)
  const [editVal, setEditVal] = useState('')

  if (!calc || calc.results.size === 0) {
    return <div className="empty-note">
      Desenhe a rede no mapa e clique em <b>▶ Calcular</b> para gerar a planilha de dimensionamento.
      {calc?.globalErrors.map((e, i) => <div key={i} className="err">⚠ {e}</div>)}
    </div>
  }

  const nodeName = (id: string) => project.nodes.find(n => n.id === id)?.name ?? '?'
  const rows = [...calc.results.values()].sort(
    (a, b) => a.collectorNumber - b.collectorNumber || a.segIndexInCollector - b.segIndexInCollector,
  )
  const maxWL = project.settings.criteria.maxWaterLevel
  const minTf = project.settings.criteria.avgTractiveForceMin

  const startEdit = (segId: string, field: string, current: number | null) => {
    setEditing({ segId, field })
    setEditVal(current == null ? '' : String(current))
  }
  const commitEdit = () => {
    if (!editing) return
    const v = editVal.trim() === '' ? null : Number(editVal.replace(',', '.'))
    const patch: any = {}
    patch[editing.field] = v != null && isFinite(v) ? v : null
    updateSegment(editing.segId, patch)
    setEditing(null)
  }
  const editableCell = (r: SegResult, field: 'qeEnd' | 'qeStart' | 'qcEnd' | 'qcStart' | 'fixedDiameter' | 'forceDepthUp' | 'forceDepthDown' | 'lengthOverride', display: string, title: string) => {
    const seg = project.segments.find(s => s.id === r.segId)!
    const isEd = editing?.segId === r.segId && editing.field === field
    if (isEd) {
      return (
        <td>
          <input
            autoFocus
            value={editVal}
            onChange={e => setEditVal(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') setEditing(null) }}
          />
        </td>
      )
    }
    return (
      <td className="cell-edit" title={title} onClick={() => startEdit(r.segId, field, (seg as any)[field])}>
        {display}
      </td>
    )
  }

  return (
    <table className="calc">
      <thead>
        <tr>
          <th title="Identificação do trecho (coletor-segmento)">Trecho</th>
          <th>Ant.</th><th>M1</th><th>M2</th>
          <th>Nó M</th><th>Nó J</th>
          <th title="Comprimento (clique para sobrescrever)">L (m)</th>
          <th>CT mont (m)</th><th>CT jus (m)</th>
          <th title="Economias/lotes contribuintes — final de plano (editável)">QE fim</th>
          <th title="Economias/lotes contribuintes — início de plano (editável)">QE ini</th>
          <th title="Vazão concentrada final (editável)">Qc,f (l/s)</th>
          <th>Qmed,i</th><th>Qmed,f</th>
          <th title="Infiltração acumulada">Inf (l/s)</th>
          <th>Qmax,i</th><th>Qmax,f</th>
          <th title="DN mínimo teórico">DN sug</th>
          <th title="DN adotado (clique para fixar; vazio = automático)">DN (mm)</th>
          <th>n</th>
          <th>S mín</th><th>S (m/m)</th>
          <th title="Profundidade a montante (clique p/ forçar)">h mont (m)</th>
          <th title="Profundidade a jusante (clique p/ forçar)">h jus (m)</th>
          <th>CF mont</th><th>CF jus</th>
          <th title="Degrau no PV jusante">Degrau</th>
          <th>y/D,i %</th><th>y/D,f %</th>
          <th>τ,i (Pa)</th><th>τ,f (Pa)</th>
          <th>V,f (m/s)</th><th>Vc (m/s)</th>
          <th>Disp M</th><th>Disp J</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => {
          const seg = project.segments.find(s => s.id === r.segId)!
          const hasErr = r.errors.length > 0
          const hasWarn = r.warnings.length > 0
          return (
            <tr
              key={r.segId}
              className={selectedSegId === r.segId ? 'selected' : ''}
              onClick={() => select(null, r.segId)}
              title={[...r.errors, ...r.warnings].join('\n')}
            >
              <td style={{ fontWeight: 700 }}>{r.colSeg}</td>
              <td>{r.prevColSeg ?? ''}</td>
              <td>{r.m1ColSeg ?? ''}</td>
              <td>{r.m2ColSeg ?? ''}</td>
              <td>{nodeName(r.nodeUp)}</td>
              <td>{nodeName(r.nodeDown)}</td>
              {editableCell(r, 'lengthOverride', fmt(r.extension, 2), 'Comprimento — clique para sobrescrever (vazio = da geometria)')}
              <td>{fmt(r.elTerrUp)}</td>
              <td>{fmt(r.elTerrDown)}</td>
              {editableCell(r, 'qeEnd', String(seg.qeEnd), 'Economias no fim de plano')}
              {editableCell(r, 'qeStart', String(seg.qeStart), 'Economias no início de plano')}
              {editableCell(r, 'qcEnd', fmt(seg.qcEnd), 'Vazão concentrada final (l/s)')}
              <td>{fmt(r.avgFlowStart, 3)}</td>
              <td>{fmt(r.avgFlowEnd, 3)}</td>
              <td>{fmt(r.intakeAccumulated, 3)}</td>
              <td>{fmt(r.initialFlowRateQi)}</td>
              <td>{fmt(r.prjFlowRateQmax)}</td>
              <td>{r.suggestedDiameter}</td>
              {editableCell(r, 'fixedDiameter', String(r.adoptedDiameter) + (seg.fixedDiameter != null ? ' 🔒' : ''), 'DN adotado — clique para fixar manualmente (vazio = automático)')}
              <td>{fmt(r.cManning, 3)}</td>
              <td>{fmt(r.slopeMinAccepted, 4)}</td>
              <td className={r.slopeAdopted < r.slopeMinAccepted - 1e-9 ? 'cell-warn' : ''}>{fmt(r.slopeAdopted, 5)}</td>
              {editableCell(r, 'forceDepthUp', fmt(r.depthUp), 'Profundidade montante — clique para forçar (vazio = automática)')}
              {editableCell(r, 'forceDepthDown', fmt(r.depthDown), 'Profundidade jusante — clique para forçar (vazio = automática)')}
              <td>{fmt(r.elColUp)}</td>
              <td>{fmt(r.elColDown)}</td>
              <td>{fmt(r.upstreamDrop)}</td>
              <td className={r.waterLevelRelStart > maxWL ? 'cell-err' : ''}>{fmt(r.waterLevelRelStart, 1)}</td>
              <td className={r.waterLevelRel > maxWL ? 'cell-err' : ''}>{fmt(r.waterLevelRel, 1)}</td>
              <td className={r.tractiveForceStart < minTf ? 'cell-warn' : ''}>{fmt(r.tractiveForceStart)}</td>
              <td className={r.tractiveForce < minTf ? 'cell-warn' : ''}>{fmt(r.tractiveForce)}</td>
              <td className={r.velocity > r.criticalVelocity && r.criticalVelocity > 0 ? 'cell-warn' : ''}>{fmt(r.velocity)}</td>
              <td>{fmt(r.criticalVelocity)}</td>
              <td>{r.inspectionTypeUp}</td>
              <td>{r.inspectionTypeDown}</td>
              <td style={{ textAlign: 'center' }}>
                <span className={`chip ${hasErr ? 'err' : hasWarn ? 'warn' : 'ok'}`}>
                  {hasErr ? '✕ erro' : hasWarn ? '⚠ aviso' : '✓ ok'}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
