import type { LayerSpec } from '../render/surfaces'

export type RGB = readonly [number, number, number]

/** What fills the air close to the camera */
export type Weather = 'snow' | 'leaves' | 'dust' | 'spray'
export interface Look {
  name: string
  line: string
  /** Direction towards the sun: heading in degrees left of the road's general direction, and height */
  sun: { turn: number; up: number; colour: RGB }
  zenith: RGB
  horizon: RGB
  glow: RGB
  bounce: RGB
  /** Coverage, scale, softness, brightness */
  clouds: readonly [number, number, number, number]
  stars: number
  /** Air: colour towards and away from the sun, density per metre, height it thins out over */
  haze: { sun: RGB; far: RGB; density: number; height: number; shafts: number }
  /** Brightness, contrast, saturation, warmth */
  grade: { exposure: number; contrast: number; saturation: number; shadows: RGB; lights: RGB }
  bloom: number
  /** Road, ground, cliff, extra */
  layers: readonly [LayerSpec, LayerSpec, LayerSpec, LayerSpec]
  /** Metres covered by one tile of each layer */
  tile: readonly [number, number, number, number]
  /** How much light passes through the ground (snow), and its colour */
  soft: { amount: number; colour: RGB }
  glints: number
  /** Colour under worn tracks */
  worn: RGB
  /** Tarmac with painted lines, on any kind of land */
  paved?: { line: RGB; edge: RGB; litter: number }
  /** How deep tyres press in, off and on the road, metres */
  press: readonly [number, number]
  /** Share of the road covered by puddles */
  puddles: number
  wet: number
  mirror: boolean
  water?: { deep: RGB; shallow: RGB; waves: number }
  lamps: number
  weather: Weather
  /** Colour of what the tyres throw up */
  spray: RGB
  /** How thick it hangs: powder and dust linger, water is thin */
  thick: number
  /** How fast dirt builds up on the paint, and its colour */
  dirt: { colour: RGB; rate: number; snow: number }
  tree: {
    kind: 'pine' | 'broadleaf' | 'shrub' | 'basalt' | 'palm'
    leaf: readonly [RGB, RGB]
    bark: RGB
    snow: number
  }
  tuft: { dry: RGB; tip: RGB; height: number; bush?: boolean }
  rock: { colour: RGB; cap: RGB; capped: number }
  /** Drawn, not photographed: ink colour, how strong the marker strokes are, steps of light.
   *  A comic has outlines and flat colour, a sketch is pencil on paper, a poster is flat colour alone,
   *  a wash is thin ink on wet paper. */
  ink?: { line: RGB; marker: number; steps: number; how?: 'comic' | 'sketch' | 'poster' | 'wash' }
  /** Real light, but laid down with a loaded brush: size of the strokes, 1 is normal */
  brush?: number
  /** Film grain, 1 is barely there */
  grain?: number
  /** Interface accent */
  accent: string
}
