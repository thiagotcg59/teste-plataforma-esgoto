/** Generates the demo SWMM INP on disk so it can be validated with the real EPA SWMM engine. */
import * as fs from 'fs'
import * as path from 'path'
import { buildSwmmInp } from '../src/swmm'
import { calculateGrowDN, emptyDesignState } from '../src/engine/calculator'
import { demoProject } from '../src/data/demo'

const demo = demoProject()
const calc = calculateGrowDN(demo.nodes, demo.segments, demo.settings, emptyDesignState())
const outDir = process.argv[2] ?? __dirname
fs.writeFileSync(path.join(outDir, 'demo.inp'), buildSwmmInp(demo, calc)!)
console.log('INP written to', outDir)
