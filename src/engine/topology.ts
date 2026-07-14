import type { NetNode, Segment } from '../types'

/**
 * Network topology resolution.
 *
 * The user draws directed segments (upstream → downstream). This module:
 *  - validates the network is a forest converging to outfall(s) (each node has ≤ 1 outgoing segment);
 *  - groups segments into "collectors" (numbered chains). At a junction, the incoming
 *    branch with the greatest accumulated upstream length continues the collector;
 *    the remaining branches terminate there and enter the downstream segment as m1/m2
 *    (RedBasica supports at most 3 incoming segments per node: prev + m1 + m2);
 *  - produces labels "collector-index" (e.g. "1-3") and a topological order.
 */

export interface TopoSeg {
  segId: string
  colSeg: string
  collectorNumber: number
  segIndexInCollector: number
  isInitial: boolean
  prevSegId: string | null
  m1SegId: string | null
  m2SegId: string | null
  downstreamSegId: string | null
}

export interface Topology {
  segs: Map<string, TopoSeg>
  /** segment ids in topological order (upstream first) */
  order: string[]
  /** node ids that are outfalls (no outgoing segment, has incoming) */
  outfalls: string[]
  errors: string[]
}

export function buildTopology(nodes: NetNode[], segments: Segment[]): Topology {
  const errors: string[] = []
  const nodeById = new Map(nodes.map(n => [n.id, n]))
  const outgoing = new Map<string, Segment[]>()
  const incoming = new Map<string, Segment[]>()

  for (const s of segments) {
    if (!nodeById.has(s.fromNode) || !nodeById.has(s.toNode)) continue
    if (!outgoing.has(s.fromNode)) outgoing.set(s.fromNode, [])
    outgoing.get(s.fromNode)!.push(s)
    if (!incoming.has(s.toNode)) incoming.set(s.toNode, [])
    incoming.get(s.toNode)!.push(s)
  }

  for (const [nodeId, outs] of outgoing) {
    if (outs.length > 1) {
      const n = nodeById.get(nodeId)
      errors.push(`Nó "${n?.name ?? nodeId}" possui ${outs.length} trechos de saída — a rede deve convergir (apenas 1 saída por nó).`)
    }
  }
  for (const [nodeId, ins] of incoming) {
    if (ins.length > 3) {
      const n = nodeById.get(nodeId)
      errors.push(`Nó "${n?.name ?? nodeId}" possui ${ins.length} trechos de chegada — máximo suportado é 3 (principal + 2 laterais).`)
    }
  }

  const outfalls: string[] = []
  for (const n of nodes) {
    const hasOut = (outgoing.get(n.id)?.length ?? 0) > 0
    const hasIn = (incoming.get(n.id)?.length ?? 0) > 0
    if (!hasOut && hasIn) outfalls.push(n.id)
  }
  if (segments.length > 0 && outfalls.length === 0) {
    errors.push('Nenhum exutório encontrado — verifique se a rede possui ciclos.')
  }

  const segLen = (s: Segment) => (s.lengthOverride != null && s.lengthOverride > 0 ? s.lengthOverride : s.length)

  // accumulated upstream length per segment (including itself) — memoized DFS
  const accLen = new Map<string, number>()
  const visiting = new Set<string>()
  let cycleDetected = false
  const calcAccLen = (s: Segment): number => {
    if (accLen.has(s.id)) return accLen.get(s.id)!
    if (visiting.has(s.id)) { cycleDetected = true; return 0 }
    visiting.add(s.id)
    let sum = segLen(s)
    for (const up of incoming.get(s.fromNode) ?? []) sum += calcAccLen(up)
    visiting.delete(s.id)
    accLen.set(s.id, sum)
    return sum
  }
  for (const s of segments) calcAccLen(s)
  if (cycleDetected) errors.push('A rede possui um ciclo (laço) — corrija o sentido dos trechos.')

  const segs = new Map<string, TopoSeg>()
  const order: string[] = []
  if (cycleDetected || errors.some(e => e.includes('saída por nó'))) {
    return { segs, order, outfalls, errors }
  }

  // Walk each collector from its head. Heads: segments whose fromNode has no incoming,
  // plus segments that lost the main-line election at a junction start a NEW collector? No —
  // collectors START at head segments only; at a junction, the branch with greatest accLen
  // continues the collector identity downstream.
  // Determine, for each node with outgoing segment, which incoming segment "continues".
  const mainIncoming = new Map<string, Segment | null>() // nodeId -> incoming seg that continues through
  for (const n of nodes) {
    const ins = incoming.get(n.id) ?? []
    if (ins.length === 0) { mainIncoming.set(n.id, null); continue }
    let best = ins[0]
    for (const s of ins) if (calcAccLen(s) > calcAccLen(best)) best = s
    mainIncoming.set(n.id, best)
  }

  // heads = segments with no incoming at fromNode
  const heads = segments.filter(s => (incoming.get(s.fromNode)?.length ?? 0) === 0)
  // deterministic ordering: by accumulated length of the full chain descending, so the
  // longest path gets collector 1 (main collector)
  const chainWeight = (head: Segment): number => {
    // walk downstream while we keep winning the election
    let cur: Segment | null = head
    let w = 0
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      w += segLen(cur)
      const outs: Segment[] = outgoing.get(cur.toNode) ?? []
      const next: Segment | null = outs[0] ?? null
      if (!next) break
      if (mainIncoming.get(cur.toNode)?.id !== cur.id) break
      cur = next
    }
    return w
  }
  heads.sort((a, b) => chainWeight(b) - chainWeight(a))

  let collectorNumber = 0
  for (const head of heads) {
    collectorNumber++
    let idx = 0
    let cur: Segment | null = head
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      idx++
      const ins = (incoming.get(cur.fromNode) ?? []).slice()
      const main = mainIncoming.get(cur.fromNode) ?? null
      const laterals = ins.filter(s => s.id !== main?.id)
      segs.set(cur.id, {
        segId: cur.id,
        colSeg: `${collectorNumber}-${idx}`,
        collectorNumber,
        segIndexInCollector: idx,
        isInitial: ins.length === 0,
        prevSegId: main?.id ?? null,
        m1SegId: laterals[0]?.id ?? null,
        m2SegId: laterals[1]?.id ?? null,
        downstreamSegId: null,
      })
      const outs: Segment[] = outgoing.get(cur.toNode) ?? []
      const next: Segment | null = outs[0] ?? null
      if (!next) break
      if (mainIncoming.get(cur.toNode)?.id !== cur.id) break // we merge as lateral; collector ends
      cur = next
    }
  }

  // downstream references
  for (const s of segments) {
    const t = segs.get(s.id)
    if (!t) continue
    const outs = outgoing.get(s.toNode) ?? []
    t.downstreamSegId = outs[0]?.id ?? null
  }

  // topological order (all incoming of fromNode processed before segment)
  const state = new Map<string, number>() // 0=unvisited 1=visiting 2=done
  const visit = (s: Segment) => {
    const st = state.get(s.id) ?? 0
    if (st === 2) return
    if (st === 1) return // cycle already reported
    state.set(s.id, 1)
    for (const up of incoming.get(s.fromNode) ?? []) visit(up)
    state.set(s.id, 2)
    order.push(s.id)
  }
  for (const s of segments) visit(s)

  return { segs, order, outfalls, errors }
}
