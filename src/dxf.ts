import type { Project, CalcState, SegResult } from './types'

/**
 * Minimal AutoCAD DXF R12 (AC1009) writer + exporters for the network plan
 * (planta) and the longitudinal profiles (perfis) — units: meters.
 * R12 ASCII is accepted by AutoCAD, BricsCAD, QGIS, LibreCAD, DraftSight, etc.
 */

// ---------------- DXF writer ----------------

interface DxfLayer { name: string; color: number }

class DxfWriter {
  private ent: string[] = []
  private layers: DxfLayer[] = []

  addLayer(name: string, color: number) {
    if (!this.layers.some(l => l.name === name)) this.layers.push({ name, color })
  }

  line(x1: number, y1: number, x2: number, y2: number, layer: string) {
    this.ent.push('0', 'LINE', '8', layer,
      '10', s(x1), '20', s(y1), '30', '0.0',
      '11', s(x2), '21', s(y2), '31', '0.0')
  }

  circle(x: number, y: number, r: number, layer: string) {
    this.ent.push('0', 'CIRCLE', '8', layer, '10', s(x), '20', s(y), '30', '0.0', '40', s(r))
  }

  polyline(pts: [number, number][], layer: string, closed = false) {
    if (pts.length < 2) return
    this.ent.push('0', 'POLYLINE', '8', layer, '66', '1', '70', closed ? '1' : '0')
    for (const [x, y] of pts) {
      this.ent.push('0', 'VERTEX', '8', layer, '10', s(x), '20', s(y), '30', '0.0')
    }
    this.ent.push('0', 'SEQEND', '8', layer)
  }

  /** halign: 0 = left (default), 1 = center */
  text(x: number, y: number, h: number, content: string, layer: string, rotation = 0, halign: 0 | 1 = 0) {
    const t = ['0', 'TEXT', '8', layer,
      '10', s(x), '20', s(y), '30', '0.0',
      '40', s(h), '1', sanitize(content), '50', s(rotation), '7', 'STANDARD']
    if (halign === 1) {
      t.push('72', '1', '73', '2', '11', s(x), '21', s(y), '31', '0.0')
    }
    this.ent.push(...t)
  }

  toString(): string {
    const out: string[] = []
    out.push('0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC')
    // tables: LTYPE (CONTINUOUS) + LAYER
    out.push('0', 'SECTION', '2', 'TABLES')
    out.push('0', 'TABLE', '2', 'LTYPE', '70', '1',
      '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
      '0', 'ENDTAB')
    out.push('0', 'TABLE', '2', 'LAYER', '70', String(this.layers.length))
    for (const l of this.layers) {
      out.push('0', 'LAYER', '2', l.name, '70', '0', '62', String(l.color), '6', 'CONTINUOUS')
    }
    out.push('0', 'ENDTAB', '0', 'ENDSEC')
    out.push('0', 'SECTION', '2', 'ENTITIES', ...this.ent, '0', 'ENDSEC', '0', 'EOF')
    return out.join('\r\n')
  }
}

const s = (n: number) => (Math.round(n * 1e6) / 1e6).toString()
const sanitize = (t: string) => t.replace(/[\r\n]/g, ' ')

function downloadDxf(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/dxf;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// DXF color indexes
const RED = 1, YELLOW = 2, GREEN = 3, CYAN = 4, BLUE = 5, WHITE = 7, GRAY = 8

// ---------------- Plan (planta) ----------------

/** Equirectangular local projection (meters), origin at network min corner */
function makeProjection(project: Project) {
  const lats = project.nodes.map(n => n.lat)
  const lngs = project.nodes.map(n => n.lng)
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  const minLat = Math.min(...lats)
  const minLng = Math.min(...lngs)
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110540
  return (lat: number, lng: number): [number, number] => [(lng - minLng) * kx, (lat - minLat) * ky]
}

export function exportPlanDXF(project: Project, calc: CalcState | null) {
  const content = buildPlanDXF(project, calc)
  if (content) downloadDxf(`${project.name.replace(/\s+/g, '_')}_planta.dxf`, content)
}

/** Builds the plan DXF content (exported separately for testability) */
export function buildPlanDXF(project: Project, calc: CalcState | null): string | null {
  if (project.nodes.length === 0) return null
  const d = new DxfWriter()
  d.addLayer('PLANTA-TRECHOS', GREEN)
  d.addLayer('PLANTA-NOS', YELLOW)
  d.addLayer('PLANTA-SETAS', CYAN)
  d.addLayer('PLANTA-TEXTO-NOS', WHITE)
  d.addLayer('PLANTA-TEXTO-TRECHOS', WHITE)
  d.addLayer('PLANTA-NAO-CONFORME', RED)

  const proj = makeProjection(project)
  const nodeById = new Map(project.nodes.map(n => [n.id, n]))

  const NODE_R = 0.6      // node circle radius (m)
  const TXT = 1.2         // text height (m)
  const TXT_SEG = 1.0

  for (const seg of project.segments) {
    const a = nodeById.get(seg.fromNode)
    const b = nodeById.get(seg.toNode)
    if (!a || !b) continue
    const [x1, y1] = proj(a.lat, a.lng)
    const [x2, y2] = proj(b.lat, b.lng)
    const r = calc?.results.get(seg.id)
    const layer = r && r.errors.length > 0 ? 'PLANTA-NAO-CONFORME' : 'PLANTA-TRECHOS'
    d.line(x1, y1, x2, y2, layer)

    // flow arrow at 60% of the segment
    const dx = x2 - x1, dy = y2 - y1
    const len = Math.hypot(dx, dy)
    if (len > 0.1) {
      const ux = dx / len, uy = dy / len
      const ax = x1 + dx * 0.6, ay = y1 + dy * 0.6
      const AR = Math.min(1.5, len * 0.1)
      d.line(ax, ay, ax - AR * ux + AR * 0.45 * -uy, ay - AR * uy + AR * 0.45 * ux, 'PLANTA-SETAS')
      d.line(ax, ay, ax - AR * ux - AR * 0.45 * -uy, ay - AR * uy - AR * 0.45 * ux, 'PLANTA-SETAS')
    }

    // segment label parallel to the line, slightly offset
    let ang = (Math.atan2(dy, dx) * 180) / Math.PI
    if (ang > 90 || ang < -90) ang += 180
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
    const off = 1.4
    const ox = -Math.sin((ang * Math.PI) / 180) * off
    const oy = Math.cos((ang * Math.PI) / 180) * off
    const label = r
      ? `${r.colSeg}  L=${r.extension.toFixed(1)}m  DN${r.adoptedDiameter}  S=${r.slopeAdopted.toFixed(4)}`
      : `L=${(seg.lengthOverride ?? seg.length).toFixed(1)}m`
    d.text(mx + ox, my + oy, TXT_SEG, label, 'PLANTA-TEXTO-TRECHOS', ang, 1)
  }

  // nodes: circle + name + CT (+ depth/CF from calc)
  const depthAt = new Map<string, { h: number; cf: number; type: string }>()
  if (calc) {
    for (const r of calc.results.values()) {
      depthAt.set(r.nodeUp, { h: r.depthUp, cf: r.elColUp, type: r.inspectionTypeUp })
      if (!calc.results.has(r.nodeDown)) {
        if (![...calc.results.values()].some(x => x.nodeUp === r.nodeDown)) {
          depthAt.set(r.nodeDown, { h: r.depthDown, cf: r.elColDown, type: r.inspectionTypeDown })
        }
      }
    }
  }
  for (const n of project.nodes) {
    const [x, y] = proj(n.lat, n.lng)
    d.circle(x, y, NODE_R, 'PLANTA-NOS')
    const info = depthAt.get(n.id)
    const lines = [
      n.name + (info ? ` (${info.type})` : ''),
      `CT=${n.groundElev.toFixed(2)}`,
      ...(info ? [`CF=${info.cf.toFixed(2)}  h=${info.h.toFixed(2)}`] : []),
    ]
    lines.forEach((t, i) => d.text(x + NODE_R + 0.4, y + 0.4 - i * (TXT + 0.35), TXT, t, 'PLANTA-TEXTO-NOS'))
  }

  d.text(0, -8, 2.5, `PLANTA DA REDE COLETORA DE ESGOTO — ${project.name.toUpperCase()} (UNIDADES: METROS)`, 'PLANTA-TEXTO-NOS')
  return d.toString()
}

// ---------------- Longitudinal profiles (perfis) ----------------

export interface ProfileDxfOptions {
  /** vertical exaggeration (default 10) */
  exaggeration?: number
  /** export only this collector (default: all) */
  collector?: number | null
}

export function exportProfilesDXF(project: Project, calc: CalcState, opts: ProfileDxfOptions = {}) {
  const content = buildProfilesDXF(project, calc, opts)
  if (!content) return
  const suffix = opts.collector != null ? `_coletor${opts.collector}` : '_perfis'
  downloadDxf(`${project.name.replace(/\s+/g, '_')}${suffix}.dxf`, content)
}

/** Builds the profiles DXF content (exported separately for testability) */
export function buildProfilesDXF(project: Project, calc: CalcState, opts: ProfileDxfOptions = {}): string | null {
  const EX = opts.exaggeration ?? 10
  const nodeName = (id: string) => project.nodes.find(n => n.id === id)?.name ?? ''

  const collectors = [...new Set([...calc.results.values()].map(r => r.collectorNumber))]
    .filter(c => opts.collector == null || c === opts.collector)
    .sort((a, b) => a - b)
  if (collectors.length === 0) return null

  const d = new DxfWriter()
  d.addLayer('PERFIL-TERRENO', GREEN)
  d.addLayer('PERFIL-COLETOR', CYAN)
  d.addLayer('PERFIL-NA', BLUE)
  d.addLayer('PERFIL-NOS', YELLOW)
  d.addLayer('PERFIL-GRADE', GRAY)
  d.addLayer('PERFIL-TEXTO', WHITE)
  d.addLayer('PERFIL-TITULO', WHITE)

  const TXT = 1.6
  let yOffset = 0

  for (const cNum of collectors) {
    const chain: SegResult[] = [...calc.results.values()]
      .filter(r => r.collectorNumber === cNum)
      .sort((a, b) => a.segIndexInCollector - b.segIndexInCollector)
    if (chain.length === 0) continue

    // stations
    let xAcc = 0
    const stations = chain.map(r => {
      const st = { r, x0: xAcc, x1: xAcc + r.extension }
      xAcc += r.extension
      return st
    })
    const totalL = xAcc

    const elevs = chain.flatMap(r => [r.elTerrUp, r.elTerrDown, r.elColUp, r.elColDown])
    const minE = Math.floor(Math.min(...elevs) - 1)
    const maxE = Math.ceil(Math.max(...elevs) + 1)

    const X = (station: number) => station
    const Y = (elev: number) => yOffset + (elev - minE) * EX

    // title
    d.text(X(0), Y(maxE) + 6, 2.5,
      `PERFIL LONGITUDINAL — COLETOR ${cNum} — ${project.name.toUpperCase()} (EXAGERO VERTICAL ${EX}X)`,
      'PERFIL-TITULO')

    // elevation grid + labels
    for (let e = minE; e <= maxE; e++) {
      d.line(X(0) - 2, Y(e), X(totalL) + 2, Y(e), 'PERFIL-GRADE')
      d.text(X(0) - 3.5, Y(e) - TXT / 2, TXT * 0.8, e.toFixed(0), 'PERFIL-TEXTO')
    }

    // terrain polyline
    const terrain: [number, number][] = [[X(stations[0].x0), Y(stations[0].r.elTerrUp)]]
    for (const st of stations) terrain.push([X(st.x1), Y(st.r.elTerrDown)])
    d.polyline(terrain, 'PERFIL-TERRENO')

    for (const { r, x0, x1 } of stations) {
      const dn = r.adoptedDiameter / 1000
      // pipe invert and crown
      d.line(X(x0), Y(r.elColUp), X(x1), Y(r.elColDown), 'PERFIL-COLETOR')
      d.line(X(x0), Y(r.elColUp + dn), X(x1), Y(r.elColDown + dn), 'PERFIL-COLETOR')
      // water level (end-of-plan lamina)
      if (r.waterLevelY > 0) {
        d.line(X(x0), Y(r.elColUp + r.waterLevelY), X(x1), Y(r.elColDown + r.waterLevelY), 'PERFIL-NA')
      }
      // segment annotation under the pipe
      const midX = X((x0 + x1) / 2)
      const midY = Y(Math.min(r.elColUp, r.elColDown)) - 2.2
      d.text(midX, midY, TXT * 0.9,
        `${r.colSeg}  DN${r.adoptedDiameter}  L=${r.extension.toFixed(1)}m  S=${r.slopeAdopted.toFixed(4)}  ` +
        `Q=${r.prjFlowRateQmax.toFixed(1)}l/s  y/D=${r.waterLevelRel.toFixed(0)}%  TAU=${r.tractiveForce.toFixed(1)}Pa`,
        'PERFIL-TEXTO', 0, 1)
    }

    // node verticals + annotations
    const annotateNode = (station: number, name: string, type: string, ct: number, cf: number, h: number) => {
      d.line(X(station), Y(ct), X(station), Y(cf), 'PERFIL-NOS')
      const tx = X(station)
      let ty = Y(ct) + 1.2
      d.text(tx, ty + 2 * (TXT + 0.4), TXT, `${name} (${type})`, 'PERFIL-TEXTO', 0, 1)
      d.text(tx, ty + (TXT + 0.4), TXT * 0.85, `CT=${ct.toFixed(2)}  CF=${cf.toFixed(2)}`, 'PERFIL-TEXTO', 0, 1)
      d.text(tx, ty, TXT * 0.85, `h=${h.toFixed(2)}m`, 'PERFIL-TEXTO', 0, 1)
      // station label at the bottom
      d.text(tx, yOffset - 3.5, TXT * 0.85, station.toFixed(1), 'PERFIL-TEXTO', 0, 1)
    }
    for (const { r, x0 } of stations) {
      annotateNode(x0, nodeName(r.nodeUp), r.inspectionTypeUp, r.elTerrUp, r.elColUp, r.depthUp)
    }
    const last = stations[stations.length - 1]
    annotateNode(last.x1, nodeName(last.r.nodeDown), last.r.inspectionTypeDown,
      last.r.elTerrDown, last.r.elColDown, last.r.depthDown)

    // axis line at the base + "ESTACA (m)"
    d.line(X(0), yOffset - 1.5, X(totalL), yOffset - 1.5, 'PERFIL-GRADE')
    d.text(X(totalL / 2), yOffset - 6.5, TXT, 'ESTACA (m)', 'PERFIL-TEXTO', 0, 1)

    // next collector block below this one
    yOffset -= (maxE - minE) * EX + 40
  }

  return d.toString()
}
