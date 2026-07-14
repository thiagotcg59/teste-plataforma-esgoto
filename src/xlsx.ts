import * as XLSX from 'xlsx'
import type { Project, CalcState } from './types'

/**
 * Multi-sheet Excel export of the calculation (equivalent to RedBasica's
 * "Export to XLS", extended with summary and nodes sheets).
 */
export function exportXlsx(project: Project, calc: CalcState) {
  if (calc.results.size === 0) return
  const nodeById = new Map(project.nodes.map(n => [n.id, n]))
  const segById = new Map(project.segments.map(s => [s.id, s]))
  const rows = [...calc.results.values()].sort(
    (a, b) => a.collectorNumber - b.collectorNumber || a.segIndexInCollector - b.segIndexInCollector,
  )
  const r2 = (n: number) => Math.round(n * 100) / 100
  const r4 = (n: number) => Math.round(n * 10000) / 10000

  // ---- sheet 1: planilha de cálculo ----
  const calcSheet = rows.map(r => {
    const seg = segById.get(r.segId)
    return {
      'Trecho': r.colSeg,
      'Trecho anterior': r.prevColSeg ?? '',
      'M1': r.m1ColSeg ?? '',
      'M2': r.m2ColSeg ?? '',
      'Nó montante': nodeById.get(r.nodeUp)?.name ?? '',
      'Nó jusante': nodeById.get(r.nodeDown)?.name ?? '',
      'L (m)': r2(r.extension),
      'CT mont (m)': r2(r.elTerrUp),
      'CT jus (m)': r2(r.elTerrDown),
      'Decl terreno (m/m)': r4(r.slopeTerr),
      'QE inicial': seg?.qeStart ?? 0,
      'QE final': seg?.qeEnd ?? 0,
      'Qc,i (l/s)': seg?.qcStart ?? 0,
      'Qc,f (l/s)': seg?.qcEnd ?? 0,
      'Qmed,i (l/s)': r4(r.avgFlowStart),
      'Qmed,f (l/s)': r4(r.avgFlowEnd),
      'Infiltração acum (l/s)': r4(r.intakeAccumulated),
      'Qmax,i (l/s)': r2(r.initialFlowRateQi),
      'Qmax,f (l/s)': r2(r.prjFlowRateQmax),
      'Qr,i (l/s)': r2(r.initialRecDesFlowQfr),
      'Qr,f (l/s)': r2(r.recDesFlowQfr),
      'DN sugerido (mm)': r.suggestedDiameter,
      'DN adotado (mm)': r.adoptedDiameter,
      'n Manning': r.cManning,
      'S mín (m/m)': r4(r.slopeMinAccepted),
      'S adotada (m/m)': Math.round(r.slopeAdopted * 1e5) / 1e5,
      'Prof mont (m)': r2(r.depthUp),
      'Prof jus (m)': r2(r.depthDown),
      'Recobrimento mont (m)': r2(r.coveringUp),
      'Recobrimento jus (m)': r2(r.coveringDown),
      'CF mont (m)': r2(r.elColUp),
      'CF jus (m)': r2(r.elColDown),
      'Degrau jusante (m)': r2(r.upstreamDrop),
      'y,i (m)': Math.round(r.waterLevelYStart * 1000) / 1000,
      'y,f (m)': Math.round(r.waterLevelY * 1000) / 1000,
      'y/D,i (%)': Math.round(r.waterLevelRelStart * 10) / 10,
      'y/D,f (%)': Math.round(r.waterLevelRel * 10) / 10,
      'Trativa,i (Pa)': r2(r.tractiveForceStart),
      'Trativa,f (Pa)': r2(r.tractiveForce),
      'V,i (m/s)': r2(r.velocityStart),
      'V,f (m/s)': r2(r.velocity),
      'Vc,f (m/s)': r2(r.criticalVelocity),
      'Dispositivo mont': r.inspectionTypeUp,
      'Dispositivo jus': r.inspectionTypeDown,
      'Erros': r.errors.join(' | '),
      'Avisos': r.warnings.join(' | '),
    }
  })

  // ---- sheet 2: contribuições ----
  const flowSheet = rows.map(r => ({
    'Trecho': r.colSeg,
    'Condominiais,i (l/s)': r4(r.condominialLinesStart),
    'Condominiais,f (l/s)': r4(r.condominialLinesEnd),
    'Linear,i (l/s)': r4(r.linearContrStart),
    'Linear,f (l/s)': r4(r.linearContrEnd),
    'Infiltração trecho (l/s)': r4(r.intakeInSeg),
    'Infiltração acumulada (l/s)': r4(r.intakeAccumulated),
    'Qmed,i (l/s)': r4(r.avgFlowStart),
    'Qmed,f (l/s)': r4(r.avgFlowEnd),
    'Qmax,i (l/s)': r4(r.maxFlowStart),
    'Qmax,f (l/s)': r4(r.maxFlowEnd),
    'Qr,i (l/s)': r4(r.recurFlowStart),
    'Qr,f (l/s)': r4(r.recurFlowEnd),
  }))

  // ---- sheet 3: nós ----
  const seenNodes = new Set<string>()
  const nodeSheet: any[] = []
  for (const r of rows) {
    if (!seenNodes.has(r.nodeUp)) {
      seenNodes.add(r.nodeUp)
      const n = nodeById.get(r.nodeUp)!
      nodeSheet.push({
        'Nó': n.name, 'Tipo': r.inspectionTypeUp,
        'CT (m)': r2(n.groundElev), 'CF (m)': r2(r.elColUp), 'Profundidade (m)': r2(r.depthUp),
        'Latitude': n.lat, 'Longitude': n.lng,
      })
    }
    const isOutfall = !rows.some(x => x.nodeUp === r.nodeDown)
    if (isOutfall && !seenNodes.has(r.nodeDown)) {
      seenNodes.add(r.nodeDown)
      const n = nodeById.get(r.nodeDown)!
      nodeSheet.push({
        'Nó': n.name, 'Tipo': r.inspectionTypeDown,
        'CT (m)': r2(n.groundElev), 'CF (m)': r2(r.elColDown), 'Profundidade (m)': r2(r.depthDown),
        'Latitude': n.lat, 'Longitude': n.lng,
      })
    }
  }

  // ---- sheet 4: resumo ----
  const c = project.settings.criteria
  const totalL = rows.reduce((s, r) => s + r.extension, 0)
  const byDN = new Map<number, number>()
  for (const r of rows) byDN.set(r.adoptedDiameter, (byDN.get(r.adoptedDiameter) ?? 0) + r.extension)
  const summarySheet: any[] = [
    { 'Item': 'Projeto', 'Valor': project.name },
    { 'Item': 'Data', 'Valor': new Date().toLocaleString('pt-BR') },
    { 'Item': 'Trechos', 'Valor': rows.length },
    { 'Item': 'Extensão total (m)', 'Valor': r2(totalL) },
    { 'Item': 'Vazão máxima de projeto (l/s)', 'Valor': r2(Math.max(...rows.map(r => r.prjFlowRateQmax))) },
    { 'Item': 'Profundidade máxima (m)', 'Valor': r2(Math.max(...rows.map(r => Math.max(r.depthUp, r.depthDown)))) },
    { 'Item': '', 'Valor': '' },
    { 'Item': '— Critérios —', 'Valor': '' },
    { 'Item': 'Consumo per capita (l/hab·dia)', 'Valor': `${c.waterConsumptionPc} / ${c.waterConsumptionPcEnd}` },
    { 'Item': 'k1 / k2 / C', 'Valor': `${c.k1Daily} / ${c.k2Hourly} / ${c.coefficientReturnC}` },
    { 'Item': 'Infiltração (l/s·km)', 'Valor': c.intakeRate * 1000 },
    { 'Item': 'Tensão trativa mínima (Pa)', 'Valor': c.avgTractiveForceMin },
    { 'Item': 'Lâmina máxima (%)', 'Valor': c.maxWaterLevel },
    { 'Item': 'DN mínimo (mm)', 'Valor': c.minDiameter },
    { 'Item': 'Recobrimento rua / passeio (m)', 'Valor': `${c.coverMinStreet} / ${c.coverMinSidewalksGs}` },
    { 'Item': '', 'Valor': '' },
    { 'Item': '— Extensão por DN —', 'Valor': '' },
    ...[...byDN.entries()].sort((a, b) => a[0] - b[0]).map(([dn, l]) => ({
      'Item': `DN ${dn} mm`, 'Valor': `${r2(l)} m (${r2((l / totalL) * 100)}%)`,
    })),
  ]

  const wb = XLSX.utils.book_new()
  const wsCalc = XLSX.utils.json_to_sheet(calcSheet)
  wsCalc['!cols'] = Object.keys(calcSheet[0] ?? {}).map(k => ({ wch: Math.max(10, k.length + 2) }))
  XLSX.utils.book_append_sheet(wb, wsCalc, 'Planilha de Cálculo')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flowSheet), 'Contribuições')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(nodeSheet), 'Nós')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summarySheet), 'Resumo')
  XLSX.writeFile(wb, `${project.name.replace(/\s+/g, '_')}_planilha.xlsx`)
}
