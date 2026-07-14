import type { Project, CalcState } from './types'

/**
 * EPA SWMM 5 input file (.INP) export — equivalent to RedBasica's SWMM export
 * (getSwmmSegments/getSwmmNodes): junctions with invert elevation and depth,
 * outfalls, circular conduits with Manning roughness and design inflows.
 */

function projFactory(project: Project) {
  const lats = project.nodes.map(n => n.lat)
  const lngs = project.nodes.map(n => n.lng)
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  const minLat = Math.min(...lats)
  const minLng = Math.min(...lngs)
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110540
  return (lat: number, lng: number): [number, number] => [(lng - minLng) * kx, (lat - minLat) * ky]
}

export function buildSwmmInp(project: Project, calc: CalcState): string | null {
  if (calc.results.size === 0) return null
  const results = [...calc.results.values()].sort(
    (a, b) => a.collectorNumber - b.collectorNumber || a.segIndexInCollector - b.segIndexInCollector,
  )
  const nodeById = new Map(project.nodes.map(n => [n.id, n]))
  const proj = projFactory(project)
  const f2 = (n: number) => n.toFixed(2)
  const f3 = (n: number) => n.toFixed(3)

  // junction data: use each segment's upstream node; outfall = last downstream
  interface J { name: string; invert: number; maxDepth: number; x: number; y: number; inflow: number; isOutfall: boolean }
  const junctions = new Map<string, J>()
  const nodeName = (id: string) => nodeById.get(id)?.name?.replace(/\s+/g, '_') ?? id

  for (const r of results) {
    const up = nodeById.get(r.nodeUp)!
    const [x, y] = proj(up.lat, up.lng)
    if (!junctions.has(r.nodeUp)) {
      junctions.set(r.nodeUp, {
        name: nodeName(r.nodeUp),
        invert: r.elColUp,
        maxDepth: r.depthUp,
        x, y,
        inflow: 0,
        isOutfall: false,
      })
    }
    // local inflow at the upstream node: the segment's own contribution at end of plan
    const own = r.condominialLinesEnd + r.linearContrEnd + r.intakeInSeg
    junctions.get(r.nodeUp)!.inflow += own
  }
  // downstream-only nodes (outfalls)
  for (const r of results) {
    if (!junctions.has(r.nodeDown) && !results.some(x => x.nodeUp === r.nodeDown)) {
      const dn = nodeById.get(r.nodeDown)!
      const [x, y] = proj(dn.lat, dn.lng)
      junctions.set(r.nodeDown, {
        name: nodeName(r.nodeDown),
        invert: r.elColDown,
        maxDepth: r.depthDown,
        x, y,
        inflow: 0,
        isOutfall: true,
      })
    }
  }

  const L: string[] = []
  L.push('[TITLE]')
  L.push(`;; ${project.name} — exportado do SaniWeb (motor RedBasica)`)
  L.push('')
  L.push('[OPTIONS]')
  L.push('FLOW_UNITS           LPS')
  L.push('INFILTRATION         HORTON')
  L.push('FLOW_ROUTING         DYNWAVE')
  L.push('START_DATE           01/01/2026')
  L.push('START_TIME           00:00:00')
  L.push('END_DATE             01/01/2026')
  L.push('END_TIME             06:00:00')
  L.push('ROUTING_STEP         5')
  L.push('LINK_OFFSETS         ELEVATION')
  L.push('')
  L.push('[JUNCTIONS]')
  L.push(';;Name           InvertElev  MaxDepth  InitDepth  SurDepth  Aponded')
  for (const j of junctions.values()) {
    if (!j.isOutfall) {
      L.push(`${j.name.padEnd(16)} ${f2(j.invert).padStart(10)} ${f2(j.maxDepth).padStart(9)}         0         0        0`)
    }
  }
  L.push('')
  L.push('[OUTFALLS]')
  L.push(';;Name           InvertElev  Type       StageData  Gated')
  for (const j of junctions.values()) {
    if (j.isOutfall) {
      L.push(`${j.name.padEnd(16)} ${f2(j.invert).padStart(10)}  FREE                  NO`)
    }
  }
  L.push('')
  L.push('[CONDUITS]')
  L.push(';;Name           FromNode         ToNode           Length     Roughness  InOffset   OutOffset  InitFlow   MaxFlow')
  for (const r of results) {
    L.push(
      `T${r.colSeg.padEnd(15)} ${nodeName(r.nodeUp).padEnd(16)} ${nodeName(r.nodeDown).padEnd(16)} ` +
      `${f2(r.extension).padStart(9)} ${f3(r.cManning || 0.013).padStart(10)} ${f2(r.elColUp).padStart(10)} ${f2(r.elColDown).padStart(10)}          0          0`,
    )
  }
  L.push('')
  L.push('[XSECTIONS]')
  L.push(';;Link           Shape        Geom1     Geom2  Geom3  Geom4  Barrels')
  for (const r of results) {
    L.push(`T${r.colSeg.padEnd(15)} CIRCULAR     ${f3(r.adoptedDiameter / 1000).padStart(6)}         0      0      0        1`)
  }
  L.push('')
  L.push('[INFLOWS]')
  L.push(';;Node           Constituent  TimeSeries  Type    Mfactor  Sfactor  Baseline  Pattern')
  for (const j of junctions.values()) {
    if (!j.isOutfall && j.inflow > 0.0001) {
      L.push(`${j.name.padEnd(16)} FLOW         ""          FLOW    1.0      1.0      ${j.inflow.toFixed(4)}`)
    }
  }
  L.push('')
  L.push('[COORDINATES]')
  L.push(';;Node           X-Coord    Y-Coord')
  for (const j of junctions.values()) {
    L.push(`${j.name.padEnd(16)} ${f2(j.x).padStart(10)} ${f2(j.y).padStart(10)}`)
  }
  L.push('')
  L.push('[REPORT]')
  L.push('INPUT      YES')
  L.push('CONTINUITY YES')
  L.push('FLOWSTATS  YES')
  L.push('')
  return L.join('\r\n')
}

export function exportSwmmInp(project: Project, calc: CalcState) {
  const content = buildSwmmInp(project, calc)
  if (!content) return
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${project.name.replace(/\s+/g, '_')}.inp`
  a.click()
  URL.revokeObjectURL(url)
}
