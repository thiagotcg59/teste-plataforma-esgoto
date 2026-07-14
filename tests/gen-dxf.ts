/** Generates demo DXF files on disk so they can be validated with a real CAD parser (ezdxf). */
import * as fs from 'fs'
import * as path from 'path'
import { buildPlanDXF, buildProfilesDXF } from '../src/dxf'
import { calculateGrowDN, emptyDesignState } from '../src/engine/calculator'
import { demoProject } from '../src/data/demo'

const demo = demoProject()
const calc = calculateGrowDN(demo.nodes, demo.segments, demo.settings, emptyDesignState())
const outDir = process.argv[2] ?? __dirname
fs.writeFileSync(path.join(outDir, 'demo_planta.dxf'), buildPlanDXF(demo, calc)!)
fs.writeFileSync(path.join(outDir, 'demo_perfis.dxf'), buildProfilesDXF(demo, calc, { exaggeration: 10 })!)
console.log('DXF files written to', outDir)
