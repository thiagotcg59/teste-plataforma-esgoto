import { useApp } from '../store'
import { fmt } from '../geo'

/** Right-side properties panel for the selected node or segment */
export default function Inspector() {
  const project = useApp(s => s.project)
  const calc = useApp(s => s.calc)
  const selectedNodeId = useApp(s => s.selectedNodeId)
  const selectedSegId = useApp(s => s.selectedSegId)
  const updateNode = useApp(s => s.updateNode)
  const updateSegment = useApp(s => s.updateSegment)
  const deleteNode = useApp(s => s.deleteNode)
  const deleteSegment = useApp(s => s.deleteSegment)
  const reverseSegment = useApp(s => s.reverseSegment)
  const splitSegment = useApp(s => s.splitSegment)

  const select = useApp(s => s.select)
  const node = project.nodes.find(n => n.id === selectedNodeId)
  const seg = project.segments.find(s => s.id === selectedSegId)

  if (node) {
    const r = calc ? [...calc.results.values()].find(x => x.nodeUp === node.id || x.nodeDown === node.id) : null
    return (
      <div className="inspector">
        <div className="insp-head">
          <h3><span className="tag">Nó</span>{node.name}</h3>
          <button className="insp-close" onClick={() => select(null, null)} title="Fechar (Esc)">✕</button>
        </div>
        <div className="field">
          <label>Nome</label>
          <input value={node.name} onChange={e => updateNode(node.id, { name: e.target.value })} />
        </div>
        <div className="field">
          <label>Cota do terreno (m) *</label>
          <input
            type="number" step="0.01" value={node.groundElev}
            onChange={e => updateNode(node.id, { groundElev: Number(e.target.value) })}
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label>Latitude</label>
            <input type="number" step="0.000001" value={node.lat}
              onChange={e => updateNode(node.id, { lat: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>Longitude</label>
            <input type="number" step="0.000001" value={node.lng}
              onChange={e => updateNode(node.id, { lng: Number(e.target.value) })} />
          </div>
        </div>
        {r && (
          <div className="result-box">
            <div className="rb-title">Resultados</div>
            <div className="kv"><span className="k">Dispositivo</span><span className="v">{r.nodeUp === node.id ? r.inspectionTypeUp : r.inspectionTypeDown}</span></div>
            <div className="kv"><span className="k">Profundidade</span><span className="v">{fmt(r.nodeUp === node.id ? r.depthUp : r.depthDown)} m</span></div>
            <div className="kv"><span className="k">Cota coletor</span><span className="v">{fmt(r.nodeUp === node.id ? r.elColUp : r.elColDown)} m</span></div>
          </div>
        )}
        <button className="btn danger" style={{ marginTop: 10, width: '100%' }} onClick={() => deleteNode(node.id)}>
          Excluir nó
        </button>
      </div>
    )
  }

  if (seg) {
    const r = calc?.results.get(seg.id)
    const numOrEmpty = (v: number | null | undefined) => (v == null ? '' : v)
    const parse = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
    return (
      <div className="inspector">
        <div className="insp-head">
          <h3><span className="tag">Trecho</span>{r ? r.colSeg : '—'}</h3>
          <button className="insp-close" onClick={() => select(null, null)} title="Fechar (Esc)">✕</button>
        </div>
        <div className="field-row">
          <div className="field">
            <label>QE início de plano</label>
            <input type="number" min="0" value={seg.qeStart}
              onChange={e => updateSegment(seg.id, { qeStart: Number(e.target.value) || 0 })} />
          </div>
          <div className="field">
            <label>QE fim de plano</label>
            <input type="number" min="0" value={seg.qeEnd}
              onChange={e => updateSegment(seg.id, { qeEnd: Number(e.target.value) || 0 })} />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label>Qc inicial (l/s)</label>
            <input type="number" step="0.01" value={seg.qcStart}
              onChange={e => updateSegment(seg.id, { qcStart: Number(e.target.value) || 0 })} />
          </div>
          <div className="field">
            <label>Qc final (l/s)</label>
            <input type="number" step="0.01" value={seg.qcEnd}
              onChange={e => updateSegment(seg.id, { qcEnd: Number(e.target.value) || 0 })} />
          </div>
        </div>
        <div className="field">
          <label>Posição da tubulação</label>
          <select value={seg.pipePosition}
            onChange={e => updateSegment(seg.id, { pipePosition: Number(e.target.value) as 0 | 1 })}>
            <option value={1}>Passeio / faixa verde (recobr. {project.settings.criteria.coverMinSidewalksGs} m)</option>
            <option value={0}>Rua / via (recobr. {project.settings.criteria.coverMinStreet} m)</option>
          </select>
        </div>
        <div className="field-row">
          <div className="field">
            <label>Comprimento (m) — auto {seg.length}</label>
            <input placeholder="auto" value={numOrEmpty(seg.lengthOverride)}
              onChange={e => updateSegment(seg.id, { lengthOverride: parse(e.target.value) })} />
          </div>
          <div className="field">
            <label>DN fixo (mm)</label>
            <input placeholder="auto" value={numOrEmpty(seg.fixedDiameter)}
              onChange={e => updateSegment(seg.id, { fixedDiameter: parse(e.target.value) })} />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label>Forçar prof. mont. (m)</label>
            <input placeholder="auto" value={numOrEmpty(seg.forceDepthUp)}
              onChange={e => updateSegment(seg.id, { forceDepthUp: parse(e.target.value) })} />
          </div>
          <div className="field">
            <label>Forçar prof. jus. (m)</label>
            <input placeholder="auto" value={numOrEmpty(seg.forceDepthDown)}
              onChange={e => updateSegment(seg.id, { forceDepthDown: parse(e.target.value) })} />
          </div>
        </div>
        <div className="field">
          <label>Declividade mínima manual (m/m)</label>
          <input placeholder={`auto (${r ? fmt(r.slopeMinAccepted, 4) : 'critério'})`} value={numOrEmpty(seg.minSlopeOverride)}
            onChange={e => updateSegment(seg.id, { minSlopeOverride: parse(e.target.value) })} />
        </div>
        {r && (
          <div className="result-box">
            <div className="rb-title">Resultados — fim de plano</div>
            <div className="kv"><span className="k">DN adotado</span><span className="v">{r.adoptedDiameter} mm (sug. {r.suggestedDiameter})</span></div>
            <div className="kv"><span className="k">Declividade</span><span className="v">{fmt(r.slopeAdopted, 5)} m/m</span></div>
            <div className="kv"><span className="k">Qmax,f / Qmax,i</span><span className="v">{fmt(r.prjFlowRateQmax)} / {fmt(r.initialFlowRateQi)} l/s</span></div>
            <div className="kv"><span className="k">Lâmina y/D</span><span className="v">{fmt(r.waterLevelRel, 1)}%</span></div>
            <div className="kv"><span className="k">Tensão trativa</span><span className="v">{fmt(r.tractiveForce)} Pa</span></div>
            <div className="kv"><span className="k">Velocidade</span><span className="v">{fmt(r.velocity)} m/s</span></div>
            <div className="kv"><span className="k">Prof. mont/jus</span><span className="v">{fmt(r.depthUp)} / {fmt(r.depthDown)} m</span></div>
            {r.errors.map((e, i) => <div key={`e${i}`} className="err">✕ {e}</div>)}
            {r.warnings.map((w, i) => <div key={`w${i}`} className="warn">⚠ {w}</div>)}
          </div>
        )}
        <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => reverseSegment(seg.id)} title="Inverter sentido do escoamento">⇄ Inverter</button>
          <button className="btn" style={{ flex: 1 }} onClick={() => splitSegment(seg.id)}
            title="Insere um nó no ponto médio, dividindo o trecho em dois (QE repartido)">✂ Dividir</button>
          <button className="btn danger" style={{ flex: 1 }} onClick={() => deleteSegment(seg.id)}>Excluir</button>
        </div>
      </div>
    )
  }

  // nothing selected — the inspector stays hidden for a clean canvas
  return null
}
