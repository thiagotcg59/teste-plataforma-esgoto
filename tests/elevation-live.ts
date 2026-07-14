/**
 * Live test of the elevation sampling strategy: 4 nearby nodes (~90 m apart)
 * must receive DIFFERENTIATED elevations thanks to the 5-point cross smoothing.
 * Run: npx esbuild tests/elevation-live.ts --bundle --platform=node --format=cjs --outfile=tests/elevation-live.cjs && node tests/elevation-live.cjs
 */
import { fetchElevations } from '../src/elevation'
import type { NetNode } from '../src/types'

const nodes: NetNode[] = [
  { id: 'a', name: 'N-1', lat: -15.78010, lng: -47.92920, groundElev: 0 },
  { id: 'b', name: 'N-2', lat: -15.78040, lng: -47.92860, groundElev: 0 },
  { id: 'c', name: 'N-3', lat: -15.78080, lng: -47.92900, groundElev: 0 },
  { id: 'd', name: 'N-4', lat: -15.78050, lng: -47.92960, groundElev: 0 },
]

fetchElevations(nodes, (_p, m) => console.log(' ', m)).then(({ elevations, provider }) => {
  console.log('provider:', provider)
  for (const n of nodes) console.log(`  ${n.name}: ${elevations.get(n.id)} m`)
  const distinct = new Set([...elevations.values()])
  if (elevations.size === 4 && distinct.size >= 3) {
    console.log('OK — nearby nodes differentiated:', [...distinct].join(', '))
  } else {
    console.error('STILL FLAT:', [...distinct].join(', '))
    process.exit(1)
  }
}).catch(e => { console.error('FAILED:', e.message); process.exit(1) })
