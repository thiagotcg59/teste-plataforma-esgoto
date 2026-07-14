import type { Project, Segment } from './types'

/**
 * Flow attribution tools — web equivalent of RedBasica's "Vazões" dialog
 * (Voronoi-based accumulation of lots/connections/population onto the network).
 * Instead of Voronoi polygons, each lot is assigned to the NEAREST SEGMENT
 * (perpendicular distance in meters), which is equivalent for network loading.
 */

export interface LotAssignResultRow {
  segId: string
  qeStartAdd: number
  qeEndAdd: number
  qcStartAdd: number
  qcEndAdd: number
}

export interface LotImportSummary {
  featuresTotal: number
  featuresAssigned: number
  patches: Map<string, LotAssignResultRow>
}

function projFactory(project: Project) {
  const lats = project.nodes.map(n => n.lat)
  const lngs = project.nodes.map(n => n.lng)
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110540
  return (lat: number, lng: number): [number, number] => [lng * kx, lat * ky]
}

/** distance from point p to segment ab (all in meters) */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(px - ax, py - ay)
  let t = ((px - ax) * dx + (py - ay) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** centroid of a GeoJSON geometry (Point, Polygon, MultiPolygon) as [lng, lat] */
function centroidOf(geom: any): [number, number] | null {
  if (!geom) return null
  if (geom.type === 'Point') return [geom.coordinates[0], geom.coordinates[1]]
  const ringAvg = (ring: number[][]): [number, number] => {
    let sx = 0, sy = 0
    const n = ring.length
    for (const c of ring) { sx += c[0]; sy += c[1] }
    return [sx / n, sy / n]
  }
  if (geom.type === 'Polygon') return ringAvg(geom.coordinates[0])
  if (geom.type === 'MultiPolygon') return ringAvg(geom.coordinates[0][0])
  if (geom.type === 'LineString') return ringAvg(geom.coordinates)
  return null
}

export type LotMode = 'economias' | 'populacao' | 'vazao'

export interface LotImportOptions {
  mode: LotMode
  /** attribute with the start-of-plan value; empty = fallback below */
  attrStart: string
  /** attribute with the end-of-plan value; empty = derive from start */
  attrEnd: string
  /** used when attrStart empty (economias mode): each feature counts this many units */
  unitsPerFeature: number
  /** growth factor start→end when attrEnd empty */
  growthFactor: number
  /** for populacao mode: inhabitants → economias conversion (hab/econ). */
  occupancyStart: number
  occupancyEnd: number
  /** ignore lots farther than this from any segment (m); 0 = no limit */
  maxDistance: number
}

/**
 * Assigns every feature of a lots GeoJSON to its nearest segment and accumulates
 * QE (economias) or Qc (l/s) additions per segment.
 */
export function assignLotsToSegments(
  project: Project,
  geojsonText: string,
  opts: LotImportOptions,
): LotImportSummary {
  const gj = JSON.parse(geojsonText.replace(/^﻿/, ''))
  const feats: any[] = gj.type === 'FeatureCollection' ? gj.features : [gj]
  const proj = projFactory(project)
  const nodeById = new Map(project.nodes.map(n => [n.id, n]))

  // pre-project segment endpoints
  const segPts = project.segments.map(s => {
    const a = nodeById.get(s.fromNode)!
    const b = nodeById.get(s.toNode)!
    const [ax, ay] = proj(a.lat, a.lng)
    const [bx, by] = proj(b.lat, b.lng)
    return { id: s.id, ax, ay, bx, by }
  })

  const patches = new Map<string, LotAssignResultRow>()
  const get = (id: string): LotAssignResultRow => {
    if (!patches.has(id)) patches.set(id, { segId: id, qeStartAdd: 0, qeEndAdd: 0, qcStartAdd: 0, qcEndAdd: 0 })
    return patches.get(id)!
  }

  let assigned = 0
  for (const f of feats) {
    const c = centroidOf(f?.geometry)
    if (!c) continue
    const [px, py] = proj(c[1], c[0])
    let best: { id: string; d: number } | null = null
    for (const sp of segPts) {
      const d = distToSegment(px, py, sp.ax, sp.ay, sp.bx, sp.by)
      if (!best || d < best.d) best = { id: sp.id, d }
    }
    if (!best) continue
    if (opts.maxDistance > 0 && best.d > opts.maxDistance) continue

    const props = f.properties ?? {}
    const rawStart = opts.attrStart ? Number(props[opts.attrStart]) : NaN
    const rawEnd = opts.attrEnd ? Number(props[opts.attrEnd]) : NaN
    const p = get(best.id)

    if (opts.mode === 'economias') {
      const vs = isFinite(rawStart) ? rawStart : opts.unitsPerFeature
      const ve = isFinite(rawEnd) ? rawEnd : vs * opts.growthFactor
      p.qeStartAdd += vs
      p.qeEndAdd += ve
    } else if (opts.mode === 'populacao') {
      const vs = isFinite(rawStart) ? rawStart : 0
      const ve = isFinite(rawEnd) ? rawEnd : vs * opts.growthFactor
      // convert inhabitants to economias so the standard engine formulas apply
      p.qeStartAdd += opts.occupancyStart > 0 ? vs / opts.occupancyStart : 0
      p.qeEndAdd += opts.occupancyEnd > 0 ? ve / opts.occupancyEnd : 0
    } else {
      const vs = isFinite(rawStart) ? rawStart : 0
      const ve = isFinite(rawEnd) ? rawEnd : vs * opts.growthFactor
      p.qcStartAdd += vs
      p.qcEndAdd += ve
    }
    assigned++
  }

  return { featuresTotal: feats.length, featuresAssigned: assigned, patches }
}

/**
 * Distributes a total number of economias proportionally to segment length
 * (largest remainder method so the totals match exactly).
 */
export function distributeByLength(
  segments: Segment[],
  totalStart: number,
  totalEnd: number,
): Map<string, { qeStart: number; qeEnd: number }> {
  const out = new Map<string, { qeStart: number; qeEnd: number }>()
  const lens = segments.map(s => (s.lengthOverride != null && s.lengthOverride > 0 ? s.lengthOverride : s.length))
  const totalL = lens.reduce((a, b) => a + b, 0)
  if (totalL === 0 || segments.length === 0) return out

  const alloc = (total: number): number[] => {
    const exact = lens.map(l => (total * l) / totalL)
    const floors = exact.map(Math.floor)
    let rest = Math.round(total - floors.reduce((a, b) => a + b, 0))
    const order = exact
      .map((e, i) => ({ i, frac: e - Math.floor(e) }))
      .sort((a, b) => b.frac - a.frac)
    const res = floors.slice()
    for (let k = 0; k < order.length && rest > 0; k++, rest--) res[order[k].i]++
    return res
  }
  const st = alloc(totalStart)
  const en = alloc(totalEnd)
  segments.forEach((s, i) => out.set(s.id, { qeStart: st[i], qeEnd: en[i] }))
  return out
}
