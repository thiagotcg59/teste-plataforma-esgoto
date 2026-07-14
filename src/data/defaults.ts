import type { Criteria, PipeEntry, Material, InspectionDeviceEntry, FlowParams, ProjectSettings } from '../types'

// Mirrors app/data/criterias.json of saniHUB RedBasica ("saniHUB - default")
export const DEFAULT_CRITERIA: Criteria = {
  name: 'saniHUB - padrão',
  waterConsumptionPc: 120,
  waterConsumptionPcEnd: 120,
  k1Daily: 1.2,
  k2Hourly: 1.5,
  coefficientReturnC: 0.8,
  intakeRate: 0.01,
  avgTractiveForceMin: 1.0,
  flowMinQmin: 1.5,
  waterSurfaceMax: 50,
  maxWaterLevel: 75,
  minDiameter: 150,
  diameterUp150: 0.0045,
  diameterUp200: 0.004,
  fromDiameter250: 0.0035,
  coverMinStreet: 0.9,
  coverMinSidewalksGs: 0.65,
  typePreferredHeadCol: 'CI',
  simplifiedTlSeg: 0,
  maxDrop: 0.5,
  bottomIbMh: 0.0,
  minStepIbMh: 0.0,
}

// Mirrors app/data/materials.json
export const DEFAULT_MATERIALS: Material[] = [
  { id: 1, name: 'PVC', minDiameter: 100, maxDiameter: 400, manningRoughness: 0.01 },
  { id: 2, name: 'PEAD', minDiameter: 100, maxDiameter: 1500, manningRoughness: 0.01 },
  { id: 3, name: 'Concreto', minDiameter: 400, maxDiameter: 1500, manningRoughness: 0.013 },
  { id: 4, name: 'Ferro', minDiameter: 150, maxDiameter: 1500, manningRoughness: 0.013 },
  { id: 5, name: 'Outro', minDiameter: 400, maxDiameter: 800, manningRoughness: 0.013 },
]

// Mirrors app/data/pipes.json
export const DEFAULT_PIPES: PipeEntry[] = [
  { diameter: 100, materialId: 1, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 150, materialId: 1, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 200, materialId: 1, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 250, materialId: 1, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 300, materialId: 1, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 350, materialId: 1, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 400, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 450, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 500, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 600, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 700, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 800, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 900, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
  { diameter: 1000, materialId: 2, manningSuggested: 0.01, manningAdopted: 0.01 },
]

// Mirrors app/data/inspection-devices.json (pt labels)
export const DEFAULT_INSPECTION_DEVICES: InspectionDeviceEntry[] = [
  { type: 'CI-0.60', maxDepth: 1.3, maxDiameterSuggested: 150 },
  { type: 'PV-0.80', maxDepth: 2.0, maxDiameterSuggested: 400 },
  { type: 'PV-1.00', maxDepth: 3.0, maxDiameterSuggested: 500 },
  { type: 'PV-1.20', maxDepth: 4.0, maxDiameterSuggested: 600 },
  { type: 'PV-1.50', maxDepth: 6.0, maxDiameterSuggested: 800 },
  { type: 'PV-2.00', maxDepth: 15.0, maxDiameterSuggested: 1000 },
]

export const DEFAULT_FLOW_PARAMS: FlowParams = {
  beginningPopulation: 0,
  finalPopulation: 0,
  occupancyRateStart: 3.5,
  occupancyRateEnd: 4.0,
  contributionSewage: false,
}

export function defaultSettings(): ProjectSettings {
  return {
    criteria: { ...DEFAULT_CRITERIA },
    pipes: DEFAULT_PIPES.map(p => ({ ...p })),
    materials: DEFAULT_MATERIALS.map(m => ({ ...m })),
    inspectionDevices: DEFAULT_INSPECTION_DEVICES.map(d => ({ ...d })),
    flow: { ...DEFAULT_FLOW_PARAMS },
  }
}
