import { useApp } from '../store'
import { fmt } from '../geo'

/** Summary report: totals, diameter distribution, compliance issues */
export default function Report() {
  const calc = useApp(s => s.calc)
  const project = useApp(s => s.project)

  if (!calc || calc.results.size === 0) {
    return <div className="empty-note">Calcule a rede para gerar o <b>relatório de dimensionamento</b> com quantitativos e conformidade.</div>
  }

  const rows = [...calc.results.values()]
  const totalL = rows.reduce((s, r) => s + r.extension, 0)
  const totalQE = project.segments.reduce((s, x) => s + x.qeEnd, 0)
  const maxDepth = Math.max(...rows.map(r => Math.max(r.depthUp, r.depthDown)))
  const totalQ = Math.max(...rows.map(r => r.prjFlowRateQmax), 0)
  const collectors = new Set(rows.map(r => r.collectorNumber)).size

  const byDN = new Map<number, number>()
  for (const r of rows) byDN.set(r.adoptedDiameter, (byDN.get(r.adoptedDiameter) ?? 0) + r.extension)

  const devices = new Map<string, number>()
  for (const r of rows) devices.set(r.inspectionTypeUp, (devices.get(r.inspectionTypeUp) ?? 0) + 1)

  const withErr = rows.filter(r => r.errors.length > 0)
  const withWarn = rows.filter(r => r.warnings.length > 0)

  const excavationVol = rows.reduce((s, r) => {
    // approximate trench volume: width = DN + 0.6m, average depth
    const w = r.adoptedDiameter / 1000 + 0.6
    return s + w * ((r.depthUp + r.depthDown) / 2) * r.extension
  }, 0)

  return (
    <div className="report">
      <h3>Resumo do dimensionamento — {project.name}</h3>
      <div className="cards">
        <div className="card"><div className="v">{rows.length}</div><div className="k">trechos</div></div>
        <div className="card"><div className="v">{collectors}</div><div className="k">coletores</div></div>
        <div className="card"><div className="v">{fmt(totalL, 0)} m</div><div className="k">extensão total</div></div>
        <div className="card"><div className="v">{fmt(totalQE, 0)}</div><div className="k">economias (fim de plano)</div></div>
        <div className="card"><div className="v">{fmt(totalQ)} l/s</div><div className="k">vazão máx. de projeto</div></div>
        <div className="card"><div className="v">{fmt(maxDepth)} m</div><div className="k">profundidade máxima</div></div>
        <div className="card"><div className="v">{fmt(excavationVol, 0)} m³</div><div className="k">escavação estimada</div></div>
      </div>

      <h3>Extensão por diâmetro</h3>
      <table className="calc" style={{ fontFamily: 'var(--font)' }}>
        <thead><tr><th>DN (mm)</th><th>Extensão (m)</th><th>%</th></tr></thead>
        <tbody>
          {[...byDN.entries()].sort((a, b) => a[0] - b[0]).map(([dn, l]) => (
            <tr key={dn}>
              <td>{dn}</td><td>{fmt(l, 1)}</td><td>{fmt((l / totalL) * 100, 1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Dispositivos de inspeção (montante dos trechos)</h3>
      <table className="calc" style={{ fontFamily: 'var(--font)' }}>
        <thead><tr><th>Tipo</th><th>Quantidade</th></tr></thead>
        <tbody>
          {[...devices.entries()].sort().map(([t, n]) => (
            <tr key={t}><td>{t}</td><td>{n}</td></tr>
          ))}
        </tbody>
      </table>

      <h3>Conformidade</h3>
      {withErr.length === 0 && withWarn.length === 0 && (
        <p style={{ color: 'var(--ok)' }}>✓ Todos os critérios de projeto atendidos.</p>
      )}
      {withErr.length > 0 && (
        <>
          <p style={{ color: 'var(--err)' }}>✕ {withErr.length} trecho(s) com erro:</p>
          <ul>{withErr.map(r => <li key={r.segId} className="err"><b>{r.colSeg}</b>: {r.errors.join('; ')}</li>)}</ul>
        </>
      )}
      {withWarn.length > 0 && (
        <>
          <p style={{ color: 'var(--warn)' }}>⚠ {withWarn.length} trecho(s) com aviso:</p>
          <ul>{withWarn.map(r => <li key={r.segId} className="warn"><b>{r.colSeg}</b>: {r.warnings.join('; ')}</li>)}</ul>
        </>
      )}
      {calc.globalErrors.length > 0 && (
        <ul>{calc.globalErrors.map((e, i) => <li key={i} className="err">{e}</li>)}</ul>
      )}
    </div>
  )
}
