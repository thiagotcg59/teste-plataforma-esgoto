import type { Project, NetNode, Segment } from '../types'
import { defaultSettings } from './defaults'
import { uid, haversine } from '../geo'

/** Small demonstration network: main collector + one side collector */
export function demoProject(): Project {
  const base = { lat: -15.7801, lng: -47.9292 }
  const mk = (name: string, dLat: number, dLng: number, elev: number): NetNode => ({
    id: uid('nd'), name, lat: base.lat + dLat, lng: base.lng + dLng, groundElev: elev,
  })
  // main collector heading east-southeast (downhill), side collector from the north
  const n1 = mk('PV-1', 0.0000, 0.0000, 812.4)
  const n2 = mk('PV-2', -0.0002, 0.0008, 811.1)
  const n3 = mk('PV-3', -0.0004, 0.0016, 809.8)
  const n4 = mk('PV-4', -0.0006, 0.0024, 808.2)
  const n5 = mk('PV-5', -0.0008, 0.0032, 806.9)
  const a1 = mk('CI-1', 0.0008, 0.0012, 813.6)
  const a2 = mk('CI-2', 0.0003, 0.0014, 812.0)
  const nodes = [n1, n2, n3, n4, n5, a1, a2]

  const seg = (from: NetNode, to: NetNode, qeStart: number, qeEnd: number): Segment => ({
    id: uid('seg'),
    fromNode: from.id,
    toNode: to.id,
    length: Math.round(haversine(from.lat, from.lng, to.lat, to.lng) * 100) / 100,
    lengthOverride: null,
    qeStart, qeEnd,
    qcStart: 0, qcEnd: 0,
    pipePosition: 1,
    forceDepthUp: null,
    forceDepthDown: null,
    fixedDiameter: null,
    minSlopeOverride: null,
  })
  const segments = [
    seg(n1, n2, 12, 18),
    seg(n2, n3, 15, 24),
    seg(n3, n4, 18, 30),
    seg(n4, n5, 10, 16),
    seg(a1, a2, 8, 14),
    seg(a2, n3, 6, 10),
  ]

  return {
    id: uid('prj'),
    name: 'Exemplo — Bairro Modelo',
    description: 'Rede de demonstração: coletor tronco (PV-1→PV-5) com coletor secundário (CI-1→PV-3)',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    nodes,
    segments,
    settings: defaultSettings(),
    outfallNodeId: null,
  }
}
