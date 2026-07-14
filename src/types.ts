// ---------- Domain types for the sewer design platform ----------

/** Node (poço de visita / caixa de inspeção / terminal de limpeza) */
export interface NetNode {
  id: string
  /** user-facing label, e.g. "PV-1" */
  name: string
  lat: number
  lng: number
  /** ground elevation (cota do terreno), meters */
  groundElev: number
}

/** Segment (trecho) drawn from upstream node to downstream node */
export interface Segment {
  id: string
  fromNode: string
  toNode: string
  /** length in meters — auto from geometry, may be overridden */
  length: number
  lengthOverride?: number | null
  /** number of contributing units (economias/lotes) at end of plan */
  qeEnd: number
  /** number of contributing units at start of plan */
  qeStart: number
  /** concentrated (point) flow at end of plan, l/s */
  qcEnd: number
  /** concentrated (point) flow at start of plan, l/s */
  qcStart: number
  /** pipe position: 1 = sidewalk/green strip (passeio), 0 = street (rua) */
  pipePosition: 0 | 1
  /** forced upstream depth (m). 0/null = automatic */
  forceDepthUp: number | null
  /** forced downstream depth (m). null = automatic */
  forceDepthDown: number | null
  /** user-fixed adopted diameter (mm). null = automatic sizing */
  fixedDiameter: number | null
  /** user-modified minimum slope (m/m). null = from criteria */
  minSlopeOverride: number | null
}

// ---------- Settings (mirror of RedBasica criteria / parameters) ----------

export interface Criteria {
  name: string
  /** per-capita water consumption, start of plan (l/hab·day) */
  waterConsumptionPc: number
  /** per-capita water consumption, end of plan (l/hab·day) */
  waterConsumptionPcEnd: number
  /** max daily coefficient k1 */
  k1Daily: number
  /** max hourly coefficient k2 */
  k2Hourly: number
  /** return coefficient C */
  coefficientReturnC: number
  /** infiltration rate (l/s·m → applied as rate*L/1000 in l/s, i.e. l/s·km) */
  intakeRate: number
  /** minimum tractive force (Pa) */
  avgTractiveForceMin: number
  /** minimum design flow (l/s) */
  flowMinQmin: number
  /** max water level for suggested DN (% of D) used in dn1mm */
  waterSurfaceMax: number
  /** max relative water level y/D (%) allowed */
  maxWaterLevel: number
  /** minimum diameter (mm) */
  minDiameter: number
  /** min slope for DN <= 150 (m/m) */
  diameterUp150: number
  /** min slope for DN <= 200 (m/m) */
  diameterUp200: number
  /** min slope for DN >= 250 (m/m) */
  fromDiameter250: number
  /** min cover under street (m) */
  coverMinStreet: number
  /** min cover under sidewalk / green strip (m) */
  coverMinSidewalksGs: number
  /** preferred head device (CI, PV, TL) */
  typePreferredHeadCol: string
  /** use simplified TL at head segments (0/1) */
  simplifiedTlSeg: number
  /** max drop (m) before TC (drop tube) */
  maxDrop: number
  /** step between inspection-box bottom and pipe (m) */
  bottomIbMh: number
  /** minimum step at IB/MH for NA adjustment (m) */
  minStepIbMh: number
}

export interface PipeEntry {
  diameter: number
  materialId: number
  manningSuggested: number
  manningAdopted: number
}

export interface Material {
  id: number
  name: string
  minDiameter: number
  maxDiameter: number
  manningRoughness: number
}

export interface InspectionDeviceEntry {
  type: string
  maxDepth: number
  maxDiameterSuggested: number
}

/** Project-level flow parameters */
export interface FlowParams {
  /** population at start of plan */
  beginningPopulation: number
  /** population at end of plan */
  finalPopulation: number
  /** inhabitants per unit (economia), start */
  occupancyRateStart: number
  /** inhabitants per unit (economia), end */
  occupancyRateEnd: number
  /** include linear (distributed) sewage contribution from population? */
  contributionSewage: boolean
}

export interface ProjectSettings {
  criteria: Criteria
  pipes: PipeEntry[]
  materials: Material[]
  inspectionDevices: InspectionDeviceEntry[]
  flow: FlowParams
}

// ---------- Computed results ----------

/** Everything computed for one segment (one row of the calculation sheet) */
export interface SegResult {
  segId: string
  /** trecho label like "1-3" */
  colSeg: string
  collectorNumber: number
  segIndexInCollector: number
  isInitial: boolean
  prevColSeg: string | null
  m1ColSeg: string | null
  m2ColSeg: string | null
  downstreamColSeg: string | null
  nodeUp: string
  nodeDown: string
  extension: number
  elTerrUp: number
  elTerrDown: number
  slopeTerr: number

  // flows (l/s)
  condominialLinesStart: number
  condominialLinesEnd: number
  linearContrStart: number
  linearContrEnd: number
  intakeInSeg: number
  intakeAccumulated: number
  avgFlowStart: number
  avgFlowEnd: number
  maxFlowStart: number
  maxFlowEnd: number
  recurFlowStart: number
  recurFlowEnd: number
  /** design flows (with Qmin floor) */
  initialFlowRateQi: number
  prjFlowRateQmax: number
  initialRecDesFlowQfr: number
  recDesFlowQfr: number

  // geometry / depths
  adoptedDiameter: number
  suggestedDiameter: number
  dnCalcMax: number
  cManning: number
  slopeMinAccepted: number
  slopeAdopted: number
  depthUp: number
  depthDown: number
  coveringUp: number
  coveringDown: number
  elColUp: number
  elColDown: number
  elTopGenUp: number
  elTopGenDown: number
  /** drop at downstream node vs next segment (m) */
  upstreamDrop: number

  // hydraulics — end of plan
  waterLevelY: number
  waterLevelRel: number // %
  tractiveForce: number
  velocity: number
  criticalVelocity: number
  // hydraulics — start of plan
  waterLevelYStart: number
  waterLevelRelStart: number
  tractiveForceStart: number
  velocityStart: number
  criticalVelocityStart: number

  // NA (water surface) elevations
  upSideNA: number
  downSideNA: number
  naDiffNeeded: number

  inspectionTypeUp: string
  inspectionTypeDown: string

  /** compliance flags */
  errors: string[]
  warnings: string[]
}

export interface CalcState {
  results: Map<string, SegResult>
  /** ordered list of segIds upstream→downstream (topological) */
  order: string[]
  globalErrors: string[]
}

export interface Project {
  id: string
  name: string
  description: string
  createdAt: string
  updatedAt: string
  nodes: NetNode[]
  segments: Segment[]
  settings: ProjectSettings
  /** id of node considered the outfall (exutório). Auto-detected if null */
  outfallNodeId: string | null
}
