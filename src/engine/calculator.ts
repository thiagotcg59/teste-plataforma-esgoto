import type { NetNode, Segment, ProjectSettings, SegResult, CalcState } from '../types'
import { buildTopology, type Topology, type TopoSeg } from './topology'
import { laminaabs, laminarel, tenstrat, velocid, velocrit, dn1mm, isInsufficient } from './hydraulics'

/**
 * Full port of the RedBasica calculation pipeline
 * (recursiveContributions + waterLevelAdjustments + calcAfter + growDN + adjustNA
 *  + calculateMinSlope + calculateMinExcavation), reorganized as pure passes over
 * a topologically-ordered segment list.
 */

/** Mutable per-segment design state persisted between runs (mimics DB columns) */
export interface DesignState {
  /** adopted diameter per segment (mm) — null means "not yet sized" */
  adoptedDiameter: Record<string, number | null>
  /** aux_depth_adjustment (m) — set by NA adjustment iterations */
  auxDepthAdjustment: Record<string, number | null>
  /** force_depth_down set automatically by "Declividade Mínima" (m) */
  autoForceDepthDown: Record<string, number | null>
}

export function emptyDesignState(): DesignState {
  return { adoptedDiameter: {}, auxDepthAdjustment: {}, autoForceDepthDown: {} }
}

const roundUp = (n: number, decimals = 0) => {
  const m = Math.pow(10, decimals)
  return Math.ceil(n * m - 1e-9) / m
}

interface Ctx {
  nodes: Map<string, NetNode>
  segments: Map<string, Segment>
  topo: Topology
  settings: ProjectSettings
  design: DesignState
  results: Map<string, SegResult>
  sewerContributionRateStart: number // l/s·km
  sewerContributionRateEnd: number
  totalExtension: number
}

const segLength = (s: Segment) =>
  s.lengthOverride != null && s.lengthOverride > 0 ? s.lengthOverride : s.length

function slopeMinAccepted(settings: ProjectSettings, dn: number): number {
  const c = settings.criteria
  if (dn <= 150) return c.diameterUp150
  if (dn <= 200) return c.diameterUp200
  return c.fromDiameter250
}

function manningFor(settings: ProjectSettings, dn: number): number {
  const p = settings.pipes.find(p => p.diameter === dn)
  return p ? p.manningAdopted : 0.013
}

function minPipeDiameterGte(settings: ProjectSettings, dn: number): number {
  const candidates = settings.pipes.map(p => p.diameter).filter(d => d >= dn)
  if (candidates.length === 0) return Math.max(...settings.pipes.map(p => p.diameter))
  return Math.min(...candidates)
}

function designFlow(settings: ProjectSettings, flow: number): number {
  if (flow === 0) return 0
  const qmin = settings.criteria.flowMinQmin
  return flow < qmin ? qmin : flow
}

function inspectionTypeFor(settings: ProjectSettings, depthUp: number, dn: number): string {
  const devices = settings.inspectionDevices
    .slice()
    .sort((a, b) => a.maxDepth - b.maxDepth)
  for (const d of devices) {
    if (depthUp <= d.maxDepth && dn <= d.maxDiameterSuggested) return d.type
  }
  return devices.length ? devices[devices.length - 1].type : '—'
}

/** Average linear contribution rate (l/s·km) — RedBasica avgLinearContributionRate */
function avgLinearContributionRate(
  settings: ProjectSettings,
  totalExtension: number,
  start: boolean,
): number {
  if (totalExtension === 0) return 0
  const { flow, criteria } = settings
  if (!flow.contributionSewage) return 0
  const population = start ? flow.beginningPopulation : flow.finalPopulation
  const consumption = start ? criteria.waterConsumptionPc : criteria.waterConsumptionPcEnd
  return (((population * consumption * criteria.coefficientReturnC) / 86400) / totalExtension) * 1000
}

/** RedBasica calc_depth_up ($RedBasica.$X$15) */
function calcDepthUp(ctx: Ctx, seg: Segment, topoSeg: TopoSeg, greaterDepth: number, adoptedDiameter: number): number {
  const c = ctx.settings.criteria
  const coverMin = seg.pipePosition === 1 ? c.coverMinSidewalksGs : c.coverMinStreet
  const forceDepthUp = seg.forceDepthUp
  const auxAdj = ctx.design.auxDepthAdjustment[seg.id] ?? 0

  if (topoSeg.isInitial) {
    if (forceDepthUp == null || forceDepthUp === 0) {
      return coverMin + adoptedDiameter / 1000
    }
    return forceDepthUp
  }

  const bottom = c.bottomIbMh

  if (forceDepthUp == null || forceDepthUp === 0) {
    const a = auxAdj === 0 ? greaterDepth + bottom : auxAdj
    const b = coverMin + bottom + adoptedDiameter / 1000
    return Math.max(greaterDepth + bottom, a, b)
  }

  if (forceDepthUp < 0) {
    if (greaterDepth + bottom > forceDepthUp) {
      const a = auxAdj === 0 ? greaterDepth + bottom : auxAdj
      return Math.max(greaterDepth + bottom, a)
    } else {
      const d = auxAdj === 0 ? forceDepthUp : auxAdj
      return Math.max(forceDepthUp, d)
    }
  }
  const e = auxAdj === 0 ? greaterDepth + bottom : auxAdj
  return Math.max(greaterDepth + bottom, forceDepthUp, e)
}

/** RedBasica calcDepthDown ($RedBasica.$Y$15) */
function calcDepthDown(
  ctx: Ctx,
  seg: Segment,
  elColUp: number,
  elTerrDown: number,
  slopeMin: number,
  adoptedDiameter: number,
): number {
  const ext = segLength(seg)
  if (ext === 0) return 0
  const c = ctx.settings.criteria
  const forceDepthDown = seg.forceDepthDown ?? ctx.design.autoForceDepthDown[seg.id] ?? null
  const y = forceDepthDown ?? 0
  const a = elTerrDown - (elColUp - slopeMin * ext)
  if (y >= 0) {
    if (forceDepthDown == null) {
      const coverMin = seg.pipePosition === 1 ? c.coverMinSidewalksGs : c.coverMinStreet
      const b = coverMin + adoptedDiameter / 1000
      return Math.max(a, b)
    }
    return Math.max(a, forceDepthDown)
  }
  if (forceDepthDown == null) return a
  return Math.max(a, forceDepthDown)
}

/** RedBasica getNaDiffNeeded */
function getNaDiffNeeded(ctx: Ctx, amtSegNa: number, upSideNA: number, naDeeper: number): number {
  const minStep = ctx.settings.criteria.minStepIbMh
  if (amtSegNa === 0 || upSideNA - naDeeper < 0.00000001) return 0
  if (upSideNA - naDeeper < minStep) return roundUp(minStep, 2)
  return roundUp(upSideNA - naDeeper, 2)
}

/** One full computation pass over all segments (flows + depths + hydraulics + NA) */
function computePass(ctx: Ctx): void {
  const { topo, settings } = ctx
  const c = settings.criteria

  for (const segId of topo.order) {
    const seg = ctx.segments.get(segId)!
    const t = topo.segs.get(segId)!
    const nodeUp = ctx.nodes.get(seg.fromNode)!
    const nodeDown = ctx.nodes.get(seg.toNode)!
    const ext = segLength(seg)

    const prev = t.prevSegId ? ctx.results.get(t.prevSegId) ?? null : null
    const m1 = t.m1SegId ? ctx.results.get(t.m1SegId) ?? null : null
    const m2 = t.m2SegId ? ctx.results.get(t.m2SegId) ?? null : null

    // ---- flows ----
    const condominialLinesEnd =
      seg.qeEnd * settings.flow.occupancyRateEnd * c.waterConsumptionPcEnd * c.coefficientReturnC / 86400
    const condominialLinesStart =
      seg.qeStart * settings.flow.occupancyRateStart * c.waterConsumptionPc * c.coefficientReturnC / 86400
    const intakeInSeg = Math.round(c.intakeRate * ext / 1000 * 1e6) / 1e6

    const linearContrEnd = ext === 0 ? 0 : (ctx.sewerContributionRateEnd * ext) / 1000
    const linearContrStart = ext === 0 ? 0 : (ctx.sewerContributionRateStart * ext) / 1000

    const subtotalUpEnd = (prev?.avgFlowEnd ?? 0) + (m1?.avgFlowEnd ?? 0) + (m2?.avgFlowEnd ?? 0)
    const subtotalUpStart = (prev?.avgFlowStart ?? 0) + (m1?.avgFlowStart ?? 0) + (m2?.avgFlowStart ?? 0)

    const avgFlowEnd = Math.round((subtotalUpEnd + condominialLinesEnd + seg.qcEnd + linearContrEnd) * 1e6) / 1e6
    const avgFlowStart = Math.round((subtotalUpStart + condominialLinesStart + seg.qcStart + linearContrStart) * 1e6) / 1e6

    const intakeAccumulated =
      (prev?.intakeAccumulated ?? 0) + (m1?.intakeAccumulated ?? 0) + (m2?.intakeAccumulated ?? 0) + intakeInSeg

    const recurFlowEnd = avgFlowEnd * c.k2Hourly + intakeAccumulated
    const maxFlowEnd = avgFlowEnd * c.k1Daily * c.k2Hourly + intakeAccumulated
    const recurFlowStart = avgFlowStart * c.k2Hourly + intakeAccumulated
    const maxFlowStart = avgFlowStart * c.k1Daily * c.k2Hourly + intakeAccumulated

    const prjFlowRateQmax = designFlow(settings, maxFlowEnd)
    const initialFlowRateQi = designFlow(settings, maxFlowStart)
    const recDesFlowQfr = designFlow(settings, recurFlowEnd)
    const initialRecDesFlowQfr = designFlow(settings, recurFlowStart)

    // ---- adopted diameter (fixed by user > design state > default rule) ----
    let adoptedDiameter: number
    if (seg.fixedDiameter != null && seg.fixedDiameter > 0) {
      adoptedDiameter = seg.fixedDiameter
    } else {
      const st = ctx.design.adoptedDiameter[seg.id]
      if (st != null) {
        adoptedDiameter = st
      } else {
        adoptedDiameter = t.isInitial
          ? c.minDiameter
          : (prev ? prev.adoptedDiameter : c.minDiameter)
      }
    }

    const slopeMin = seg.minSlopeOverride ?? (ext === 0 ? 0 : slopeMinAccepted(settings, adoptedDiameter))
    const cManning = ext === 0 ? 0 : manningFor(settings, adoptedDiameter)

    // ---- depths & elevations ----
    const greaterDepth = Math.max(m1?.depthDown ?? 0, m2?.depthDown ?? 0, !t.isInitial && ext > 0 ? prev?.depthDown ?? 0 : 0)
    const depthUp = calcDepthUp(ctx, seg, t, greaterDepth, adoptedDiameter)
    const coveringUp = depthUp - adoptedDiameter / 1000
    const elColUp = nodeUp.groundElev - depthUp

    const depthDown = calcDepthDown(ctx, seg, elColUp, nodeDown.groundElev, slopeMin, adoptedDiameter)
    const coveringDown = depthDown - adoptedDiameter / 1000
    const elColDown = nodeDown.groundElev - depthDown
    const elTopGenUp = nodeUp.groundElev - coveringUp
    const elTopGenDown = nodeDown.groundElev - coveringDown
    const slopeAdopted = ext === 0 ? 0 : Math.round(((elTopGenUp - elTopGenDown) / ext) * 1e6) / 1e6

    const slopeTerr = ext === 0 ? 0 : Math.round(((nodeUp.groundElev - nodeDown.groundElev) / ext) * 1e4) / 1e4

    // ---- suggested diameter ----
    const dnReq = slopeAdopted > 0
      ? dn1mm(Math.max(prjFlowRateQmax, initialFlowRateQi), slopeAdopted, cManning, c.waterSurfaceMax)
      : 0
    const suggestedDiameter = dnReq < c.minDiameter ? c.minDiameter : minPipeDiameterGte(settings, dnReq)

    // ---- hydraulics ----
    const h = (fn: (q: number, d: number, i: number, n: number) => number, q: number) =>
      ext === 0 || slopeAdopted <= 0 ? 0 : fn(q, adoptedDiameter, slopeAdopted, cManning)

    const waterLevelY = h(laminaabs, prjFlowRateQmax)
    const waterLevelRel = h(laminarel, prjFlowRateQmax) * 100
    const tractiveForce = h(tenstrat, recDesFlowQfr)
    const velocity = h(velocid, prjFlowRateQmax)
    const criticalVelocity = h(velocrit, prjFlowRateQmax)

    const waterLevelYStart = h(laminaabs, initialFlowRateQi)
    const waterLevelRelStart = h(laminarel, initialFlowRateQi) * 100
    const tractiveForceStart = h(tenstrat, initialRecDesFlowQfr)
    const velocityStart = h(velocid, initialFlowRateQi)
    const criticalVelocityStart = h(velocrit, initialFlowRateQi)

    // ---- NA (water surface) ----
    const yMax = Math.max(waterLevelY, waterLevelYStart)
    const upSideNA = ext === 0 ? 0 : elColUp + (isInsufficient(yMax) ? 0 : yMax)
    const downSideNA = ext === 0 ? 0 : elColDown + (isInsufficient(yMax) ? 0 : yMax)

    const amtSegNa = prev?.downSideNA ?? 0
    const m1Na = m1?.downSideNA ?? 0
    const m2Na = m2?.downSideNA ?? 0
    const nonZero = [amtSegNa, m1Na, m2Na].filter(v => v !== 0)
    const naDeeper = nonZero.length === 0 ? 0 : Math.min(...nonZero)
    const naDiffNeeded = getNaDiffNeeded(ctx, amtSegNa, upSideNA, naDeeper)

    // ---- inspection device ----
    const inspectionTypeUp =
      t.isInitial && c.simplifiedTlSeg === 1 ? 'TL' : inspectionTypeFor(settings, depthUp, adoptedDiameter)

    // ---- dn_calc_max (for growing DN) ----
    const dnCalcMax = t.isInitial
      ? suggestedDiameter
      : Math.max(
          suggestedDiameter,
          prev?.adoptedDiameter ?? 0,
          m1?.adoptedDiameter ?? 0,
          m2?.adoptedDiameter ?? 0,
        )

    const r: SegResult = {
      segId: seg.id,
      colSeg: t.colSeg,
      collectorNumber: t.collectorNumber,
      segIndexInCollector: t.segIndexInCollector,
      isInitial: t.isInitial,
      prevColSeg: t.prevSegId ? topo.segs.get(t.prevSegId)!.colSeg : null,
      m1ColSeg: t.m1SegId ? topo.segs.get(t.m1SegId)!.colSeg : null,
      m2ColSeg: t.m2SegId ? topo.segs.get(t.m2SegId)!.colSeg : null,
      downstreamColSeg: t.downstreamSegId ? topo.segs.get(t.downstreamSegId)!.colSeg : null,
      nodeUp: seg.fromNode,
      nodeDown: seg.toNode,
      extension: ext,
      elTerrUp: nodeUp.groundElev,
      elTerrDown: nodeDown.groundElev,
      slopeTerr,
      condominialLinesStart,
      condominialLinesEnd,
      linearContrStart,
      linearContrEnd,
      intakeInSeg,
      intakeAccumulated,
      avgFlowStart,
      avgFlowEnd,
      maxFlowStart,
      maxFlowEnd,
      recurFlowStart,
      recurFlowEnd,
      initialFlowRateQi,
      prjFlowRateQmax,
      initialRecDesFlowQfr,
      recDesFlowQfr,
      adoptedDiameter,
      suggestedDiameter,
      dnCalcMax,
      cManning,
      slopeMinAccepted: slopeMin,
      slopeAdopted,
      depthUp,
      depthDown,
      coveringUp,
      coveringDown,
      elColUp,
      elColDown,
      elTopGenUp,
      elTopGenDown,
      upstreamDrop: 0, // filled in post pass
      waterLevelY,
      waterLevelRel,
      tractiveForce,
      velocity,
      criticalVelocity,
      waterLevelYStart,
      waterLevelRelStart,
      tractiveForceStart,
      velocityStart,
      criticalVelocityStart,
      upSideNA,
      downSideNA,
      naDiffNeeded,
      inspectionTypeUp,
      inspectionTypeDown: '',
      errors: [],
      warnings: [],
    }
    ctx.results.set(seg.id, r)
  }

  // ---- post pass (calcAfter): downstream inspection types, drops, compliance ----
  for (const segId of topo.order) {
    const r = ctx.results.get(segId)!
    const t = topo.segs.get(segId)!
    const down = t.downstreamSegId ? ctx.results.get(t.downstreamSegId) : null
    r.inspectionTypeDown = down ? down.inspectionTypeUp : r.inspectionTypeUp
    if (down) {
      // drop at the downstream node: our invert vs the next segment's upstream invert
      r.upstreamDrop = Math.round((r.elColDown - down.elColUp) * 1e6) / 1e6
    }
    checkCompliance(ctx, r)
  }
}

function checkCompliance(ctx: Ctx, r: SegResult): void {
  const c = ctx.settings.criteria
  r.errors = []
  r.warnings = []
  if (r.extension === 0) return

  if (isInsufficient(r.waterLevelY) || isInsufficient(r.waterLevelYStart)) {
    r.errors.push('Diâmetro insuficiente (conduto afogado)')
  } else {
    if (r.waterLevelRel > c.maxWaterLevel + 1e-9)
      r.errors.push(`Lâmina final ${r.waterLevelRel.toFixed(1)}% > máx ${c.maxWaterLevel}%`)
    if (r.waterLevelRelStart > c.maxWaterLevel + 1e-9)
      r.errors.push(`Lâmina inicial ${r.waterLevelRelStart.toFixed(1)}% > máx ${c.maxWaterLevel}%`)
    if (r.tractiveForce < c.avgTractiveForceMin - 1e-9)
      r.warnings.push(`Tensão trativa final ${r.tractiveForce.toFixed(2)} Pa < mín ${c.avgTractiveForceMin} Pa`)
    if (r.tractiveForceStart < c.avgTractiveForceMin - 1e-9)
      r.warnings.push(`Tensão trativa inicial ${r.tractiveForceStart.toFixed(2)} Pa < mín ${c.avgTractiveForceMin} Pa`)
    if (r.velocity > r.criticalVelocity && r.criticalVelocity > 0)
      r.warnings.push(`Velocidade final ${r.velocity.toFixed(2)} m/s > crítica ${r.criticalVelocity.toFixed(2)} m/s`)
  }
  if (r.slopeAdopted <= 0) r.errors.push('Declividade adotada nula ou adversa')
  else if (r.slopeAdopted < r.slopeMinAccepted - 1e-9)
    r.warnings.push(`Declividade ${r.slopeAdopted.toFixed(4)} < mín ${r.slopeMinAccepted.toFixed(4)} m/m`)
  const coverMin = 0 // covering already guaranteed by depth calc unless forced
  if (r.coveringUp < coverMin) r.warnings.push('Recobrimento a montante insuficiente')
  if (r.upstreamDrop > 0.005 && r.upstreamDrop >= ctx.settings.criteria.maxDrop)
    r.warnings.push(`Degrau ${r.upstreamDrop.toFixed(2)} m ≥ ${ctx.settings.criteria.maxDrop} m — requer tubo de queda (TC)`)
  const maxDev = Math.max(...ctx.settings.inspectionDevices.map(d => d.maxDepth))
  if (r.depthUp > maxDev) r.warnings.push(`Profundidade ${r.depthUp.toFixed(2)} m > máx dos dispositivos (${maxDev} m)`)
}

function makeCtx(
  nodes: NetNode[],
  segments: Segment[],
  settings: ProjectSettings,
  design: DesignState,
): Ctx | { errors: string[] } {
  const topo = buildTopology(nodes, segments)
  if (topo.errors.length > 0 && topo.order.length === 0) {
    return { errors: topo.errors }
  }
  const totalExtension = segments.reduce((s, x) => s + segLength(x), 0)
  const ctx: Ctx = {
    nodes: new Map(nodes.map(n => [n.id, n])),
    segments: new Map(segments.map(s => [s.id, s])),
    topo,
    settings,
    design,
    results: new Map(),
    totalExtension,
    sewerContributionRateStart: avgLinearContributionRate(settings, totalExtension, true),
    sewerContributionRateEnd: avgLinearContributionRate(settings, totalExtension, false),
  }
  return ctx
}

function toCalcState(ctx: Ctx): CalcState {
  return { results: ctx.results, order: ctx.topo.order, globalErrors: ctx.topo.errors }
}

/** Plain calculation with current adopted diameters (importData + contributions + WLA) */
export function calculate(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  const ctx = makeCtx(nodes, segments, settings, design)
  if ('errors' in ctx) return { results: new Map(), order: [], globalErrors: ctx.errors }
  computePass(ctx)
  // persist adopted diameters into design state
  for (const [id, r] of ctx.results) ctx.design.adoptedDiameter[id] = r.adoptedDiameter
  return toCalcState(ctx)
}

/** "Calcular DN": adopt the suggested diameter everywhere, then recompute (RedBasica calculateDN) */
export function calculateDN(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  const ctx = makeCtx(nodes, segments, settings, design)
  if ('errors' in ctx) return { results: new Map(), order: [], globalErrors: ctx.errors }
  computePass(ctx)
  for (let i = 0; i < 3; i++) {
    let changed = false
    for (const [id, r] of ctx.results) {
      const seg = ctx.segments.get(id)!
      if (seg.fixedDiameter != null) continue
      if (r.adoptedDiameter !== r.suggestedDiameter) {
        ctx.design.adoptedDiameter[id] = r.suggestedDiameter
        changed = true
      }
    }
    if (!changed) break
    ctx.results.clear()
    computePass(ctx)
  }
  for (const [id, r] of ctx.results) ctx.design.adoptedDiameter[id] = r.adoptedDiameter
  return toCalcState(ctx)
}

/**
 * "DN Crescente": iterate adopting dn_calc_max (suggested, never smaller than any
 * upstream adopted DN) until the max water level criterion is met (RedBasica growDN,
 * max 15 iterations).
 */
export function calculateGrowDN(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  const ctx = makeCtx(nodes, segments, settings, design)
  if ('errors' in ctx) return { results: new Map(), order: [], globalErrors: ctx.errors }
  computePass(ctx)
  const maxWL = settings.criteria.maxWaterLevel

  for (let iter = 0; iter <= 15; iter++) {
    let changed = false
    for (const segId of ctx.topo.order) {
      const r = ctx.results.get(segId)!
      const seg = ctx.segments.get(segId)!
      if (seg.fixedDiameter != null) continue
      const t = ctx.topo.segs.get(segId)!
      const prevAdopted = t.prevSegId ? ctx.results.get(t.prevSegId)!.adoptedDiameter : 0
      const target = t.isInitial || r.dnCalcMax > prevAdopted ? r.dnCalcMax : prevAdopted
      if (target !== r.adoptedDiameter) {
        ctx.design.adoptedDiameter[segId] = target
        changed = true
      }
    }
    if (changed) {
      ctx.results.clear()
      computePass(ctx)
    }
    const violates = [...ctx.results.values()].some(
      r => r.waterLevelRel > maxWL || r.waterLevelRelStart > maxWL,
    )
    if (!violates && !changed) break
    if (!violates && iter > 0) {
      // last check: no upstream diameter may exceed downstream
      const anyLarger = [...ctx.results.values()].some(r => {
        const t = ctx.topo.segs.get(r.segId)!
        const ups = [t.prevSegId, t.m1SegId, t.m2SegId]
          .filter((x): x is string => x != null)
          .map(id => ctx.results.get(id)!.adoptedDiameter)
        return ups.some(d => d > r.adoptedDiameter)
      })
      if (!anyLarger) break
    }
  }
  for (const [id, r] of ctx.results) ctx.design.adoptedDiameter[id] = r.adoptedDiameter
  return toCalcState(ctx)
}

/** "Ajustar NA": iterate deepening segments so upstream water surfaces are not drowned (adjustNA) */
export function adjustNA(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
  iterationMax = 10,
): { state: CalcState; converged: boolean } {
  // reset water level adjustments first (like RedBasica resetWaterLevel inside adjustNA)
  design.auxDepthAdjustment = {}
  let ctx = makeCtx(nodes, segments, settings, design)
  if ('errors' in ctx) return { state: { results: new Map(), order: [], globalErrors: ctx.errors }, converged: false }
  computePass(ctx)

  let count = 0
  let maxDiff = Math.max(0, ...[...ctx.results.values()].map(r => r.naDiffNeeded))
  while (count < iterationMax && maxDiff !== 0) {
    for (const [id, r] of ctx.results) {
      if (r.naDiffNeeded > 0) {
        design.auxDepthAdjustment[id] = Math.round((r.depthUp + r.naDiffNeeded) * 100) / 100
      }
    }
    ctx.results.clear()
    computePass(ctx)
    maxDiff = Math.max(0, ...[...ctx.results.values()].map(r => r.naDiffNeeded))
    count++
  }
  for (const [id, r] of ctx.results) design.adoptedDiameter[id] = r.adoptedDiameter
  return { state: toCalcState(ctx), converged: maxDiff === 0 }
}

/**
 * "Declividade Mínima": impose on each segment the downstream depth required by the
 * next segment's junction, so pipes run at the minimum slope (calculateMinSlope).
 */
export function calculateMinSlope(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  let ctx = makeCtx(nodes, segments, settings, design)
  if ('errors' in ctx) return { results: new Map(), order: [], globalErrors: ctx.errors }
  computePass(ctx)

  for (let iter = 0; iter < 5; iter++) {
    // aux_h_imp_depth: for each segment, the greater_depth used by the segment that follows it
    let changed = false
    for (const [id] of ctx.results) {
      const t = ctx.topo.segs.get(id)!
      if (!t.downstreamSegId) continue
      const down = ctx.results.get(t.downstreamSegId)!
      const r = ctx.results.get(id)!
      // depth the downstream junction actually needs from us: its depthUp minus bottom step
      const needed = down.depthUp - settings.criteria.bottomIbMh
      if (needed > 0 && Math.abs(needed - r.depthDown) > 0.0005) {
        const cur = ctx.design.autoForceDepthDown[id]
        if (cur == null || Math.abs(cur - needed) > 0.0005) {
          ctx.design.autoForceDepthDown[id] = Math.round(needed * 100) / 100
          changed = true
        }
      }
    }
    if (!changed) break
    ctx.results.clear()
    computePass(ctx)
  }
  for (const [id, r] of ctx.results) ctx.design.adoptedDiameter[id] = r.adoptedDiameter
  return toCalcState(ctx)
}

/** "Escavação Mínima": clear automatic forced downstream depths (calculateMinExc) */
export function calculateMinExcavation(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  design.autoForceDepthDown = {}
  return calculate(nodes, segments, settings, design)
}

/** "Resetar NA": clear water-level adjustments (resetWaterLevel) */
export function resetWaterLevel(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  design.auxDepthAdjustment = {}
  return calculate(nodes, segments, settings, design)
}

/** "Resetar DN": clear adopted diameters (clearDiameters) */
export function clearDiameters(
  nodes: NetNode[], segments: Segment[], settings: ProjectSettings, design: DesignState,
): CalcState {
  design.adoptedDiameter = {}
  return calculate(nodes, segments, settings, design)
}
