import { useApp } from '../store'
import { fmt } from '../geo'

/** Detailed flow contributions per segment (RedBasica "Contribuições" table) */
export default function FlowsTable() {
  const calc = useApp(s => s.calc)

  if (!calc || calc.results.size === 0) {
    return <div className="empty-note">Calcule a rede para visualizar o detalhamento das <b>contribuições de vazão</b> por trecho.</div>
  }
  const rows = [...calc.results.values()].sort(
    (a, b) => a.collectorNumber - b.collectorNumber || a.segIndexInCollector - b.segIndexInCollector,
  )
  return (
    <table className="calc">
      <thead>
        <tr>
          <th>Trecho</th>
          <th title="Ligações condominiais — início">Condominiais,i (l/s)</th>
          <th title="Ligações condominiais — fim">Condominiais,f (l/s)</th>
          <th title="Contribuição linear distribuída — início">Linear,i (l/s)</th>
          <th title="Contribuição linear distribuída — fim">Linear,f (l/s)</th>
          <th title="Infiltração no trecho">Infiltr. trecho (l/s)</th>
          <th title="Infiltração acumulada">Infiltr. acum. (l/s)</th>
          <th title="Vazão média — início">Qmed,i (l/s)</th>
          <th title="Vazão média — fim">Qmed,f (l/s)</th>
          <th title="Q recorrente (k2) — início">Qr,i (l/s)</th>
          <th title="Q recorrente (k2) — fim">Qr,f (l/s)</th>
          <th title="Q máxima (k1·k2) — início">Qmax,i (l/s)</th>
          <th title="Q máxima (k1·k2) — fim">Qmax,f (l/s)</th>
          <th title="Vazões de projeto (≥ Qmin)">Qi proj (l/s)</th>
          <th>Qf proj (l/s)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.segId}>
            <td style={{ fontWeight: 700 }}>{r.colSeg}</td>
            <td>{fmt(r.condominialLinesStart, 4)}</td>
            <td>{fmt(r.condominialLinesEnd, 4)}</td>
            <td>{fmt(r.linearContrStart, 4)}</td>
            <td>{fmt(r.linearContrEnd, 4)}</td>
            <td>{fmt(r.intakeInSeg, 4)}</td>
            <td>{fmt(r.intakeAccumulated, 4)}</td>
            <td>{fmt(r.avgFlowStart, 4)}</td>
            <td>{fmt(r.avgFlowEnd, 4)}</td>
            <td>{fmt(r.recurFlowStart, 3)}</td>
            <td>{fmt(r.recurFlowEnd, 3)}</td>
            <td>{fmt(r.maxFlowStart, 3)}</td>
            <td>{fmt(r.maxFlowEnd, 3)}</td>
            <td>{fmt(r.initialFlowRateQi, 2)}</td>
            <td>{fmt(r.prjFlowRateQmax, 2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
