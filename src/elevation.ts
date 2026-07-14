import type { NetNode } from './types'

/**
 * Automatic ground-elevation lookup (equivalent to sampling the DEM/MDT in QGIS).
 *
 * Primary source: **AWS Terrain Tiles (Terrarium)** — free, no key, CORS-enabled.
 * Elevation is decoded from PNG pixels: e = (R·256 + G + B/256) − 32768, giving
 * 1/256 m encoding resolution on an already-interpolated grid (z15 ≈ 4.8 m/px).
 * Combined with bilinear sub-pixel interpolation, nearby nodes always receive
 * smoothly differentiated fractional elevations — unlike the integer-valued
 * SRTM APIs, which return the same value for every node inside a 30 m cell.
 *
 * Fallbacks: OpenTopoData (5-point cross smoothing) → Open-Elevation.
 */

export interface ElevationResult {
  elevations: Map<string, number>
  provider: string
  lowPrecision: boolean
}

interface Pt { lat: number; lng: number }

// ---------------- Terrarium tiles (primary) ----------------

const TERRARIUM_Z = 15 // max zoom of the dataset (~4.8 m/px at equator)

function tileCoords(lat: number, lng: number, z: number) {
  const n = 2 ** z
  const x = ((lng + 180) / 360) * n
  const latR = (lat * Math.PI) / 180
  const y = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n
  return { x, y }
}

async function loadTerrariumTile(tx: number, ty: number, z: number): Promise<ImageData> {
  const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`)
  if (!res.ok) throw new Error(`Terrarium HTTP ${res.status}`)
  const bmp = await createImageBitmap(await res.blob())
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  return ctx.getImageData(0, 0, bmp.width, bmp.height)
}

function decodePixel(img: ImageData, px: number, py: number): number {
  const i = (py * img.width + px) * 4
  const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2]
  return r * 256 + g + b / 256 - 32768
}

async function terrariumElevations(
  nodes: NetNode[],
  onProgress?: (pct: number, msg: string) => void,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const tiles = new Map<string, ImageData>()

  // group nodes per tile so each tile is fetched once
  const needed = new Map<string, { tx: number; ty: number }>()
  for (const n of nodes) {
    const { x, y } = tileCoords(n.lat, n.lng, TERRARIUM_Z)
    const tx = Math.floor(x), ty = Math.floor(y)
    needed.set(`${tx}/${ty}`, { tx, ty })
  }
  let done = 0
  for (const [key, { tx, ty }] of needed) {
    tiles.set(key, await loadTerrariumTile(tx, ty, TERRARIUM_Z))
    done++
    onProgress?.((done / needed.size) * 90, `Baixando terreno: ${done}/${needed.size} tile(s) — AWS Terrarium z${TERRARIUM_Z}`)
  }

  for (const n of nodes) {
    const { x, y } = tileCoords(n.lat, n.lng, TERRARIUM_Z)
    const tx = Math.floor(x), ty = Math.floor(y)
    const img = tiles.get(`${tx}/${ty}`)!
    const size = img.width // 256
    // sub-pixel position (pixel centers at +0.5)
    const fx = (x - tx) * size - 0.5
    const fy = (y - ty) * size - 0.5
    const x0 = Math.floor(fx), y0 = Math.floor(fy)
    const dx = fx - x0, dy = fy - y0
    const cl = (v: number) => Math.min(Math.max(v, 0), size - 1)
    const p00 = decodePixel(img, cl(x0), cl(y0))
    const p10 = decodePixel(img, cl(x0 + 1), cl(y0))
    const p01 = decodePixel(img, cl(x0), cl(y0 + 1))
    const p11 = decodePixel(img, cl(x0 + 1), cl(y0 + 1))
    const e = p00 * (1 - dx) * (1 - dy) + p10 * dx * (1 - dy) + p01 * (1 - dx) * dy + p11 * dx * dy
    if (isFinite(e) && e > -11000 && e < 9000) out.set(n.id, Math.round(e * 100) / 100)
  }
  return out
}

// ---------------- API fallbacks ----------------

async function fetchOpenTopoData(points: Pt[], dataset: string): Promise<(number | null)[]> {
  const locations = points.map(p => `${p.lat.toFixed(7)},${p.lng.toFixed(7)}`).join('|')
  const res = await fetch(`https://api.opentopodata.org/v1/${dataset}?locations=${locations}&interpolation=cubic`)
  if (!res.ok) throw new Error(`OpenTopoData HTTP ${res.status}`)
  const json = await res.json()
  if (json.status !== 'OK') throw new Error(json.error ?? 'OpenTopoData error')
  return json.results.map((r: any) => (r.elevation == null ? null : Number(r.elevation)))
}

async function fetchOpenElevation(points: Pt[]): Promise<(number | null)[]> {
  const res = await fetch('https://api.open-elevation.com/api/v1/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locations: points.map(p => ({ latitude: p.lat, longitude: p.lng })) }),
  })
  if (!res.ok) throw new Error(`Open-Elevation HTTP ${res.status}`)
  const json = await res.json()
  return json.results.map((r: any) => (r.elevation == null ? null : Number(r.elevation)))
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** 5-point sampling cross around a node (±30 m) to smooth integer-valued APIs */
function samplingCross(n: NetNode, d = 30): Pt[] {
  const dLat = d / 110540
  const dLng = d / (111320 * Math.cos((n.lat * Math.PI) / 180))
  return [
    { lat: n.lat, lng: n.lng },
    { lat: n.lat + dLat, lng: n.lng },
    { lat: n.lat - dLat, lng: n.lng },
    { lat: n.lat, lng: n.lng + dLng },
    { lat: n.lat, lng: n.lng - dLng },
  ]
}

function combineCross(samples: (number | null)[]): number | null {
  const center = samples[0]
  if (center == null || !isFinite(center)) {
    const valid = samples.filter((v): v is number => v != null && isFinite(v))
    return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null
  }
  let sum = center * 2
  let w = 2
  for (const v of samples.slice(1)) {
    if (v != null && isFinite(v)) { sum += v; w += 1 }
  }
  return sum / w
}

async function apiCrossElevations(
  nodes: NetNode[],
  fetcher: (pts: Pt[]) => Promise<(number | null)[]>,
  batchSize: number,
  label: string,
  onProgress?: (pct: number, msg: string) => void,
): Promise<Map<string, number>> {
  const SAMPLES = 5
  const allPts: Pt[] = nodes.flatMap(n => samplingCross(n))
  const elevs: (number | null)[] = []
  while (elevs.length < allPts.length) {
    if (elevs.length > 0) await sleep(1100)
    elevs.push(...await fetcher(allPts.slice(elevs.length, elevs.length + batchSize)))
    const nodesDone = Math.min(Math.floor(elevs.length / SAMPLES), nodes.length)
    onProgress?.((elevs.length / allPts.length) * 100, `Amostrando terreno: ${nodesDone}/${nodes.length} nós — ${label}`)
  }
  const out = new Map<string, number>()
  nodes.forEach((n, i) => {
    const combined = combineCross(elevs.slice(i * SAMPLES, i * SAMPLES + SAMPLES))
    if (combined != null) out.set(n.id, Math.round(combined * 100) / 100)
  })
  return out
}

// ---------------- Public entry point ----------------

/**
 * Fetches ground elevations for the given nodes with the highest-precision
 * source available. Throws only if every provider fails.
 */
export async function fetchElevations(
  nodes: NetNode[],
  onProgress?: (pct: number, msg: string) => void,
): Promise<ElevationResult> {
  if (nodes.length === 0) return { elevations: new Map(), provider: '', lowPrecision: false }

  // 1. Terrarium tiles — fractional, smoothly interpolated, no rate limit
  try {
    const elevations = await terrariumElevations(nodes, onProgress)
    if (elevations.size > 0) {
      return { elevations, provider: 'AWS Terrain Tiles (Terrarium, ~5 m/px, precisão decimal)', lowPrecision: false }
    }
  } catch { /* fall through */ }

  // 2. OpenTopoData with cross smoothing
  for (const dataset of ['mapzen', 'srtm30m']) {
    try {
      const elevations = await apiCrossElevations(
        nodes, p => fetchOpenTopoData(p, dataset), 100, `OpenTopoData ${dataset}`, onProgress)
      if (elevations.size > 0) {
        return { elevations, provider: `OpenTopoData ${dataset} + interpolação local`, lowPrecision: false }
      }
    } catch { /* next */ }
  }

  // 3. Open-Elevation (coarse)
  try {
    const elevations = await apiCrossElevations(nodes, fetchOpenElevation, 500, 'Open-Elevation', onProgress)
    if (elevations.size > 0) {
      return { elevations, provider: 'Open-Elevation + interpolação local (baixa precisão)', lowPrecision: true }
    }
  } catch { /* give up */ }

  throw new Error('Nenhum serviço de elevação respondeu — verifique sua conexão com a internet.')
}

/** true when many nodes received identical elevations (genuinely flat DEM area) */
export function looksFlat(elevations: Map<string, number>): boolean {
  if (elevations.size < 2) return false
  const distinct = new Set([...elevations.values()].map(v => v.toFixed(2)))
  return distinct.size <= Math.max(1, Math.floor(elevations.size / 3))
}
