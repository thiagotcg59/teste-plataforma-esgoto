import type { Project, NetNode, Segment, CalcState } from './types'
import { defaultSegment } from './store'
import { uid, haversine } from './geo'
import { defaultSettings } from './data/defaults'

function download(filename: string, content: string, mime = 'text/plain', withBom = false) {
  // BOM only for CSV so Excel detects UTF-8; JSON must stay BOM-free
  const blob = new Blob([withBom ? '﻿' + content : content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function exportProjectJSON(project: Project) {
  download(`${project.name.replace(/\s+/g, '_')}.saniweb.json`, JSON.stringify(project, null, 2), 'application/json')
}

export function exportGeoJSON(project: Project, calc: CalcState | null) {
  const nodeById = new Map(project.nodes.map(n => [n.id, n]))
  const features: any[] = []
  for (const n of project.nodes) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [n.lng, n.lat] },
      properties: { kind: 'node', name: n.name, ground_elev: n.groundElev },
    })
  }
  for (const s of project.segments) {
    const a = nodeById.get(s.fromNode)
    const b = nodeById.get(s.toNode)
    if (!a || !b) continue
    const r = calc?.results.get(s.id)
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] },
      properties: {
        kind: 'segment',
        trecho: r?.colSeg ?? '',
        L: s.lengthOverride ?? s.length,
        QE_FP: s.qeEnd, QE_IP: s.qeStart,
        DN: r?.adoptedDiameter ?? null,
        S: r?.slopeAdopted ?? null,
        n: r?.cManning ?? null,
        h_p1: r?.depthUp ?? null, h_p2: r?.depthDown ?? null,
        Qmax_f: r?.prjFlowRateQmax ?? null, Qmax_i: r?.initialFlowRateQi ?? null,
        yrel_f: r?.waterLevelRel ?? null, Trativa_f: r?.tractiveForce ?? null,
        V_f: r?.velocity ?? null, Vc_f: r?.criticalVelocity ?? null,
        disp_p1: r?.inspectionTypeUp ?? null,
      },
    })
  }
  download(
    `${project.name.replace(/\s+/g, '_')}.geojson`,
    JSON.stringify({ type: 'FeatureCollection', features }, null, 2),
    'application/geo+json',
  )
}

/** Import nodes/segments from a GeoJSON FeatureCollection (LineStrings become chains of segments) */
export function importGeoJSON(text: string): Pick<Project, 'nodes' | 'segments'> {
  const gj = JSON.parse(text)
  const feats: any[] = gj.type === 'FeatureCollection' ? gj.features : [gj]
  const nodes: NetNode[] = []
  const segments: Segment[] = []
  const tol = 1e-7
  const findOrCreate = (lng: number, lat: number, elev = 0): NetNode => {
    const found = nodes.find(n => Math.abs(n.lat - lat) < tol && Math.abs(n.lng - lng) < tol)
    if (found) return found
    const n: NetNode = { id: uid('nd'), name: `N-${nodes.length + 1}`, lat, lng, groundElev: elev }
    nodes.push(n)
    return n
  }
  for (const f of feats) {
    if (!f?.geometry) continue
    const props = f.properties ?? {}
    if (f.geometry.type === 'Point') {
      const [lng, lat] = f.geometry.coordinates
      const n = findOrCreate(lng, lat, Number(props.ground_elev ?? props.COTA ?? props.elev ?? 0))
      if (props.name) n.name = String(props.name)
    } else if (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString') {
      const lines: number[][][] =
        f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates
      for (const line of lines) {
        for (let i = 0; i < line.length - 1; i++) {
          const a = findOrCreate(line[i][0], line[i][1], Number(line[i][2] ?? 0))
          const b = findOrCreate(line[i + 1][0], line[i + 1][1], Number(line[i + 1][2] ?? 0))
          const s = defaultSegment(a.id, b.id, haversine(a.lat, a.lng, b.lat, b.lng))
          if (props.QE_FP != null || props.QEF != null) s.qeEnd = Number(props.QE_FP ?? props.QEF) || 0
          if (props.QE_IP != null || props.QEI != null) s.qeStart = Number(props.QE_IP ?? props.QEI) || 0
          segments.push(s)
        }
      }
    }
  }
  return { nodes, segments }
}

export function importProjectJSON(text: string): Project {
  const p = JSON.parse(text.replace(/^﻿/, '')) as Project
  if (!Array.isArray(p.nodes) || !Array.isArray(p.segments)) {
    throw new Error('Arquivo não é um projeto SaniWeb válido')
  }
  const d = defaultSettings()
  p.settings = {
    criteria: { ...d.criteria, ...(p.settings?.criteria ?? {}) },
    pipes: p.settings?.pipes?.length ? p.settings.pipes : d.pipes,
    materials: p.settings?.materials?.length ? p.settings.materials : d.materials,
    inspectionDevices: p.settings?.inspectionDevices?.length ? p.settings.inspectionDevices : d.inspectionDevices,
    flow: { ...d.flow, ...(p.settings?.flow ?? {}) },
  }
  return p
}

/** Export the full calculation sheet as CSV (semicolon-separated, pt-BR friendly) */
export function exportCalcCSV(project: Project, calc: CalcState) {
  const nodeById = new Map(project.nodes.map(n => [n.id, n]))
  const cols = [
    'Trecho', 'Trecho anterior', 'M1', 'M2', 'Nó montante', 'Nó jusante', 'L (m)',
    'Cota terreno mont. (m)', 'Cota terreno jus. (m)', 'Decl. terreno (m/m)',
    'QE final', 'QE inicial', 'Qmed_i (l/s)', 'Qmed_f (l/s)', 'Infiltração acum. (l/s)',
    'Qmax_i (l/s)', 'Qmax_f (l/s)', 'Qr_i (l/s)', 'Qr_f (l/s)',
    'DN sugerido (mm)', 'DN adotado (mm)', 'n Manning', 'Decl. mín (m/m)', 'Decl. adotada (m/m)',
    'Prof. mont. (m)', 'Prof. jus. (m)', 'Recobr. mont. (m)', 'Recobr. jus. (m)',
    'Cota coletor mont. (m)', 'Cota coletor jus. (m)', 'Degrau jusante (m)',
    'y_i (m)', 'y_f (m)', 'y/D_i (%)', 'y/D_f (%)',
    'Trativa_i (Pa)', 'Trativa_f (Pa)', 'V_i (m/s)', 'V_f (m/s)', 'Vc_f (m/s)',
    'Dispositivo mont.', 'Dispositivo jus.', 'Erros', 'Avisos',
  ]
  const lines = [cols.join(';')]
  const sorted = [...calc.results.values()].sort((a, b) =>
    a.collectorNumber - b.collectorNumber || a.segIndexInCollector - b.segIndexInCollector)
  const f = (n: number, d = 4) => n.toFixed(d).replace('.', ',')
  for (const r of sorted) {
    lines.push([
      r.colSeg, r.prevColSeg ?? '', r.m1ColSeg ?? '', r.m2ColSeg ?? '',
      nodeById.get(r.nodeUp)?.name ?? '', nodeById.get(r.nodeDown)?.name ?? '',
      f(r.extension, 2), f(r.elTerrUp, 2), f(r.elTerrDown, 2), f(r.slopeTerr, 4),
      String(project.segments.find(s => s.id === r.segId)?.qeEnd ?? 0),
      String(project.segments.find(s => s.id === r.segId)?.qeStart ?? 0),
      f(r.avgFlowStart, 3), f(r.avgFlowEnd, 3), f(r.intakeAccumulated, 3),
      f(r.initialFlowRateQi, 2), f(r.prjFlowRateQmax, 2), f(r.initialRecDesFlowQfr, 2), f(r.recDesFlowQfr, 2),
      String(r.suggestedDiameter), String(r.adoptedDiameter), f(r.cManning, 3),
      f(r.slopeMinAccepted, 4), f(r.slopeAdopted, 5),
      f(r.depthUp, 2), f(r.depthDown, 2), f(r.coveringUp, 2), f(r.coveringDown, 2),
      f(r.elColUp, 2), f(r.elColDown, 2), f(r.upstreamDrop, 2),
      f(r.waterLevelYStart, 3), f(r.waterLevelY, 3), f(r.waterLevelRelStart, 1), f(r.waterLevelRel, 1),
      f(r.tractiveForceStart, 2), f(r.tractiveForce, 2), f(r.velocityStart, 2), f(r.velocity, 2), f(r.criticalVelocity, 2),
      r.inspectionTypeUp, r.inspectionTypeDown,
      `"${r.errors.join(' | ')}"`, `"${r.warnings.join(' | ')}"`,
    ].join(';'))
  }
  download(`${project.name.replace(/\s+/g, '_')}_planilha.csv`, lines.join('\r\n'), 'text/csv', true)
}
