/**
 * Hydraulic functions for partially-full circular pipes (Manning equation),
 * ported 1:1 from saniHUB RedBasica (app/models/Calculation.py).
 *
 * Conventions (same as the original):
 *   qls  — flow in l/s
 *   dmm  — diameter in mm
 *   imm  — slope in m/m
 *   nman — Manning roughness coefficient
 *
 * A return of INSUFFICIENT (-8888888888) means the pipe is undersized
 * (the required wetted angle exceeds 2π — pipe would run full).
 */

const TWO_PI = 2 * 3.14159265358979

export const INSUFFICIENT = -8888888888

/** Dimensionless section factor E = n·Q / (√I · D^(8/3)) */
export function eh(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  return (nman * qls / 1000) / (Math.sqrt(imm) * Math.pow(dmm / 1000, 8 / 3))
}

/** Linearized estimate used to seed/drive the θ fixed-point iteration */
export function ehlin(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  return 8 * Math.pow(Math.pow((nman * qls / 1000) / (Math.sqrt(imm) * Math.pow(dmm / 1000, 8 / 3)), 3) / 4, 0.2)
}

/** Central wetted angle θ (rad) via fixed-point iteration: θ = sin θ + E'·θ^0.4 */
export function angteta(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  const k = ehlin(qls, dmm, imm, nman)
  let tta = 3
  let ttb = Math.sin(tta) + k * Math.pow(tta, 0.4)
  let guard = 0
  while (Math.abs(tta - ttb) > 0.00001 && guard++ < 10000) {
    tta = ttb
    ttb = Math.sin(tta) + k * Math.pow(tta, 0.4)
    if (!isFinite(ttb)) return TWO_PI + 1 // diverged → treat as insufficient
  }
  return ttb
}

/** Hydraulic radius Rh (m) */
export function raiohidr(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  const t = angteta(qls, dmm, imm, nman)
  if (t < TWO_PI) return (dmm / (1000 * 4)) * (1 - Math.sin(t) / t)
  return INSUFFICIENT
}

/** Absolute water depth y (m) */
export function laminaabs(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  const t = angteta(qls, dmm, imm, nman)
  if (t < TWO_PI) return (dmm / (1000 * 2)) * (1 - Math.cos(t / 2))
  return INSUFFICIENT
}

/** Relative water depth y/D (0–1) */
export function laminarel(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  const t = angteta(qls, dmm, imm, nman)
  if (t < TWO_PI) return 0.5 * (1 - Math.cos(t / 2))
  return INSUFFICIENT
}

/** Wetted area (m²) */
export function areamolh(qls: number, dmm: number, imm: number, nman: number): number {
  if (qls === 0) return 0
  const t = angteta(qls, dmm, imm, nman)
  if (t < TWO_PI) return (Math.pow(dmm / 1000, 2) / 8) * (t - Math.sin(t))
  return INSUFFICIENT
}

/** Tractive force τ = ρ·g·Rh·I (Pa) */
export function tenstrat(qls: number, dmm: number, imm: number, nman: number): number {
  if (angteta(qls, dmm, imm, nman) < TWO_PI) {
    return raiohidr(qls, dmm, imm, nman) * imm * 1000 * 9.81
  }
  return INSUFFICIENT
}

/** Velocity V = Rh^(2/3)·√I / n (m/s) */
export function velocid(qls: number, dmm: number, imm: number, nman: number): number {
  if (nman === 0) return 0
  if (angteta(qls, dmm, imm, nman) < TWO_PI) {
    return (Math.pow(raiohidr(qls, dmm, imm, nman), 0.6667) * Math.sqrt(imm)) / nman
  }
  return INSUFFICIENT
}

/** Critical velocity Vc = 6·√(g·Rh) (m/s) */
export function velocrit(qls: number, dmm: number, imm: number, nman: number): number {
  if (nman === 0) return 0
  if (angteta(qls, dmm, imm, nman) < TWO_PI) {
    return Math.sqrt(raiohidr(qls, dmm, imm, nman) * 9.8) * 6
  }
  return INSUFFICIENT
}

/** Section-factor polynomial for target relative depth (blades up to ~50-75%) */
export function e2(tirmx: number): number {
  if (tirmx === 0) return 0
  return -0.7867 * Math.pow(tirmx, 3) + 1.2133 * Math.pow(tirmx, 2) - 0.0912 * tirmx
}

/**
 * Minimum theoretical diameter (mm) so that the relative depth at flow qls
 * equals tirmx (%) — RedBasica dn1mm.
 */
export function dn1mm(qls: number, imm: number, nman: number, tirmx: number): number {
  if (qls === 0 || imm <= 0) return 0
  return 1000 * Math.pow((nman * qls / 1000) / (e2(tirmx / 100) * Math.sqrt(imm)), 3 / 8)
}

export function isInsufficient(v: number): boolean {
  return v <= INSUFFICIENT + 1
}
