import { create } from 'zustand'
import type { NetNode, Segment, Project, ProjectSettings, CalcState } from './types'
import { defaultSettings } from './data/defaults'
import { haversine, uid } from './geo'
import {
  calculate, calculateDN, calculateGrowDN, adjustNA, calculateMinSlope,
  calculateMinExcavation, resetWaterLevel, clearDiameters,
  emptyDesignState, type DesignState,
} from './engine/calculator'

export type Tool = 'select' | 'addNode' | 'drawSegment' | 'delete'
export type BottomTab = 'table' | 'flows' | 'profile' | 'report'

const STORAGE_KEY = 'saniweb.project.v1'

function newProject(): Project {
  return {
    id: uid('prj'),
    name: 'Projeto sem título',
    description: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    nodes: [],
    segments: [],
    settings: defaultSettings(),
    outfallNodeId: null,
  }
}

export function defaultSegment(fromNode: string, toNode: string, length: number): Segment {
  return {
    id: uid('seg'),
    fromNode,
    toNode,
    length: Math.round(length * 100) / 100,
    lengthOverride: null,
    qeEnd: 0,
    qeStart: 0,
    qcEnd: 0,
    qcStart: 0,
    pipePosition: 1,
    forceDepthUp: null,
    forceDepthDown: null,
    fixedDiameter: null,
    minSlopeOverride: null,
  }
}

interface AppState {
  project: Project
  design: DesignState
  calc: CalcState | null
  tool: Tool
  bottomTab: BottomTab
  selectedNodeId: string | null
  selectedSegId: string | null
  /** node id pending as the start of a segment being drawn */
  drawFromNodeId: string | null
  dialog: 'none' | 'criteria' | 'pipes' | 'flow' | 'project' | 'help'
  statusMsg: string
  dirty: boolean

  // actions
  setTool: (t: Tool) => void
  setBottomTab: (t: BottomTab) => void
  setDialog: (d: AppState['dialog']) => void
  select: (nodeId: string | null, segId: string | null) => void
  setDrawFrom: (nodeId: string | null) => void

  addNode: (lat: number, lng: number, groundElev?: number) => NetNode
  updateNode: (id: string, patch: Partial<NetNode>) => void
  moveNode: (id: string, lat: number, lng: number) => void
  deleteNode: (id: string) => void
  addSegment: (fromNode: string, toNode: string) => Segment | null
  updateSegment: (id: string, patch: Partial<Segment>) => void
  deleteSegment: (id: string) => void
  reverseSegment: (id: string) => void

  updateSettings: (patch: Partial<ProjectSettings>) => void
  updateProjectMeta: (patch: Partial<Pick<Project, 'name' | 'description'>>) => void

  runCalculate: () => void
  runCalculateDN: () => void
  runGrowDN: () => void
  runAdjustNA: (iterations?: number) => void
  runMinSlope: () => void
  runMinExcavation: () => void
  runResetNA: () => void
  runClearDiameters: () => void

  newProjectAction: () => void
  loadProject: (p: Project) => void
  saveLocal: () => void
  setStatus: (s: string) => void

  /** splits a segment at its midpoint, inserting a new node (QE split 50/50) */
  splitSegment: (id: string) => void
  /** applies ground elevations fetched from a terrain API */
  applyElevations: (elevs: Map<string, number>) => void
  /** bulk-patch QE/Qc on many segments (flow distribution tools) */
  applySegmentPatches: (patches: Map<string, Partial<Segment>>, statusMsg?: string) => void
}

function recalcLengths(nodes: NetNode[], segments: Segment[]): Segment[] {
  const byId = new Map(nodes.map(n => [n.id, n]))
  return segments.map(s => {
    const a = byId.get(s.fromNode)
    const b = byId.get(s.toNode)
    if (!a || !b) return s
    return { ...s, length: Math.round(haversine(a.lat, a.lng, b.lat, b.lng) * 100) / 100 }
  })
}

function loadLocal(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Project
    if (!p.nodes || !p.segments || !p.settings) return null
    // merge settings with defaults for forward compatibility
    const d = defaultSettings()
    p.settings = {
      criteria: { ...d.criteria, ...p.settings.criteria },
      pipes: p.settings.pipes?.length ? p.settings.pipes : d.pipes,
      materials: p.settings.materials?.length ? p.settings.materials : d.materials,
      inspectionDevices: p.settings.inspectionDevices?.length ? p.settings.inspectionDevices : d.inspectionDevices,
      flow: { ...d.flow, ...p.settings.flow },
    }
    return p
  } catch {
    return null
  }
}

export const useApp = create<AppState>((set, get) => {
  const initial = loadLocal() ?? newProject()

  const persist = () => {
    const { project } = get()
    project.updatedAt = new Date().toISOString()
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)) } catch { /* full */ }
  }

  const afterMutation = (recalc = true) => {
    persist()
    if (recalc) {
      const { project, design } = get()
      const calc = calculate(project.nodes, project.segments, project.settings, design)
      set({ calc, dirty: false })
    } else {
      set({ dirty: true })
    }
  }

  return {
    project: initial,
    design: emptyDesignState(),
    calc: null,
    tool: 'select',
    bottomTab: 'table',
    selectedNodeId: null,
    selectedSegId: null,
    drawFromNodeId: null,
    dialog: 'none',
    statusMsg: 'Pronto. Desenhe a rede com as ferramentas do mapa e clique em Calcular.',
    dirty: false,

    setTool: t => set({ tool: t, drawFromNodeId: null }),
    setBottomTab: t => set({ bottomTab: t }),
    setDialog: d => set({ dialog: d }),
    select: (nodeId, segId) => set({ selectedNodeId: nodeId, selectedSegId: segId }),
    setDrawFrom: nodeId => set({ drawFromNodeId: nodeId }),

    addNode: (lat, lng, groundElev = 0) => {
      const { project } = get()
      const n: NetNode = {
        id: uid('nd'),
        name: `N-${project.nodes.length + 1}`,
        lat, lng, groundElev,
      }
      set({ project: { ...project, nodes: [...project.nodes, n] } })
      afterMutation(false)
      return n
    },

    updateNode: (id, patch) => {
      const { project } = get()
      const nodes = project.nodes.map(n => (n.id === id ? { ...n, ...patch } : n))
      const segments = 'lat' in patch || 'lng' in patch ? recalcLengths(nodes, project.segments) : project.segments
      set({ project: { ...project, nodes, segments } })
      afterMutation()
    },

    moveNode: (id, lat, lng) => {
      const { project } = get()
      const nodes = project.nodes.map(n => (n.id === id ? { ...n, lat, lng } : n))
      const segments = recalcLengths(nodes, project.segments)
      set({ project: { ...project, nodes, segments } })
      afterMutation()
    },

    deleteNode: id => {
      const { project } = get()
      const segments = project.segments.filter(s => s.fromNode !== id && s.toNode !== id)
      const nodes = project.nodes.filter(n => n.id !== id)
      set({
        project: { ...project, nodes, segments },
        selectedNodeId: null,
        drawFromNodeId: get().drawFromNodeId === id ? null : get().drawFromNodeId,
      })
      afterMutation()
    },

    addSegment: (fromNode, toNode) => {
      const { project } = get()
      if (fromNode === toNode) return null
      if (project.segments.some(s => s.fromNode === fromNode && s.toNode === toNode)) return null
      const a = project.nodes.find(n => n.id === fromNode)
      const b = project.nodes.find(n => n.id === toNode)
      if (!a || !b) return null
      const s = defaultSegment(fromNode, toNode, haversine(a.lat, a.lng, b.lat, b.lng))
      set({ project: { ...project, segments: [...project.segments, s] } })
      afterMutation()
      return s
    },

    updateSegment: (id, patch) => {
      const { project } = get()
      const segments = project.segments.map(s => (s.id === id ? { ...s, ...patch } : s))
      set({ project: { ...project, segments } })
      afterMutation()
    },

    deleteSegment: id => {
      const { project, design } = get()
      delete design.adoptedDiameter[id]
      delete design.auxDepthAdjustment[id]
      delete design.autoForceDepthDown[id]
      set({ project: { ...project, segments: project.segments.filter(s => s.id !== id) }, selectedSegId: null })
      afterMutation()
    },

    reverseSegment: id => {
      const { project } = get()
      const segments = project.segments.map(s =>
        s.id === id ? { ...s, fromNode: s.toNode, toNode: s.fromNode } : s,
      )
      set({ project: { ...project, segments } })
      afterMutation()
    },

    updateSettings: patch => {
      const { project } = get()
      set({ project: { ...project, settings: { ...project.settings, ...patch } } })
      afterMutation()
    },

    updateProjectMeta: patch => {
      const { project } = get()
      set({ project: { ...project, ...patch } })
      persist()
    },

    runCalculate: () => {
      const { project, design } = get()
      const calc = calculate(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Cálculo executado') })
      persist()
    },
    runCalculateDN: () => {
      const { project, design } = get()
      const calc = calculateDN(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Diâmetros dimensionados (DN calculado)') })
      persist()
    },
    runGrowDN: () => {
      const { project, design } = get()
      const calc = calculateGrowDN(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Diâmetros dimensionados (DN crescente)') })
      persist()
    },
    runAdjustNA: (iterations = 10) => {
      const { project, design } = get()
      const { state, converged } = adjustNA(project.nodes, project.segments, project.settings, design, iterations)
      set({
        calc: state,
        statusMsg: converged
          ? statusFrom(state, 'Ajuste de NA concluído')
          : 'Atenção: ainda há trechos que necessitam ajuste de NA — repita com mais iterações.',
      })
      persist()
    },
    runMinSlope: () => {
      const { project, design } = get()
      const calc = calculateMinSlope(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Declividade mínima aplicada') })
      persist()
    },
    runMinExcavation: () => {
      const { project, design } = get()
      const calc = calculateMinExcavation(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Escavação mínima aplicada') })
      persist()
    },
    runResetNA: () => {
      const { project, design } = get()
      const calc = resetWaterLevel(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Ajustes de NA resetados') })
      persist()
    },
    runClearDiameters: () => {
      const { project, design } = get()
      const calc = clearDiameters(project.nodes, project.segments, project.settings, design)
      set({ calc, statusMsg: statusFrom(calc, 'Diâmetros resetados para o mínimo') })
      persist()
    },

    newProjectAction: () => {
      set({
        project: newProject(),
        design: emptyDesignState(),
        calc: null,
        selectedNodeId: null,
        selectedSegId: null,
        drawFromNodeId: null,
        statusMsg: 'Novo projeto criado.',
      })
      persist()
    },

    loadProject: p => {
      set({
        project: p,
        design: emptyDesignState(),
        calc: null,
        selectedNodeId: null,
        selectedSegId: null,
        drawFromNodeId: null,
        statusMsg: `Projeto "${p.name}" carregado.`,
      })
      persist()
    },

    saveLocal: persist,
    setStatus: s => set({ statusMsg: s }),

    splitSegment: id => {
      const { project } = get()
      const seg = project.segments.find(s => s.id === id)
      if (!seg) return
      const a = project.nodes.find(n => n.id === seg.fromNode)
      const b = project.nodes.find(n => n.id === seg.toNode)
      if (!a || !b) return
      const mid: NetNode = {
        id: uid('nd'),
        name: `N-${project.nodes.length + 1}`,
        lat: (a.lat + b.lat) / 2,
        lng: (a.lng + b.lng) / 2,
        groundElev: Math.round(((a.groundElev + b.groundElev) / 2) * 100) / 100,
      }
      const half = (v: number) => Math.round(v * 50) / 100 // v/2 with 2 decimals
      const mk = (from: string, to: string): Segment => ({
        ...seg,
        id: uid('seg'),
        fromNode: from,
        toNode: to,
        lengthOverride: seg.lengthOverride != null ? half(seg.lengthOverride) : null,
        qeStart: Math.round(seg.qeStart / 2),
        qeEnd: Math.round(seg.qeEnd / 2),
        qcStart: half(seg.qcStart),
        qcEnd: half(seg.qcEnd),
        forceDepthUp: null,
        forceDepthDown: null,
      })
      const nodes = [...project.nodes, mid]
      const s1 = mk(seg.fromNode, mid.id)
      const s2 = mk(mid.id, seg.toNode)
      // put the rounding leftover on the downstream half
      s2.qeStart = seg.qeStart - s1.qeStart
      s2.qeEnd = seg.qeEnd - s1.qeEnd
      s2.qcStart = Math.round((seg.qcStart - s1.qcStart) * 100) / 100
      s2.qcEnd = Math.round((seg.qcEnd - s1.qcEnd) * 100) / 100
      // recompute geometric lengths against the actual node list
      const segsNew = recalcLengths(nodes, [s1, s2])
      const segments = [...project.segments.filter(s => s.id !== id), ...segsNew]
      set({
        project: { ...project, nodes, segments },
        selectedSegId: null,
        selectedNodeId: mid.id,
        statusMsg: `Trecho dividido — novo nó ${mid.name} criado no ponto médio.`,
      })
      afterMutation()
    },

    applyElevations: elevs => {
      const { project } = get()
      const nodes = project.nodes.map(n => (elevs.has(n.id) ? { ...n, groundElev: elevs.get(n.id)! } : n))
      set({
        project: { ...project, nodes },
        statusMsg: `Cotas do terreno atualizadas em ${elevs.size} nó(s) a partir do modelo digital de elevação.`,
      })
      afterMutation()
    },

    applySegmentPatches: (patches, statusMsg) => {
      const { project } = get()
      const segments = project.segments.map(s => (patches.has(s.id) ? { ...s, ...patches.get(s.id)! } : s))
      set({ project: { ...project, segments }, ...(statusMsg ? { statusMsg } : {}) })
      afterMutation()
    },
  }
})

function statusFrom(calc: CalcState, okMsg: string): string {
  if (calc.globalErrors.length > 0) return `Erro: ${calc.globalErrors[0]}`
  const errs = [...calc.results.values()].reduce((n, r) => n + r.errors.length, 0)
  const warns = [...calc.results.values()].reduce((n, r) => n + r.warnings.length, 0)
  if (errs > 0) return `${okMsg} — ${errs} erro(s) e ${warns} aviso(s) de conformidade. Veja a tabela.`
  if (warns > 0) return `${okMsg} — ${warns} aviso(s) de conformidade.`
  return `${okMsg} — todos os critérios atendidos. ✓`
}
