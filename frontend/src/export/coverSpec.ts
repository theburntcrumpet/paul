import type { Paper } from '../api/client'

/** KDP's bleed on each outside edge of a paperback cover, in inches. */
export const BLEED = 0.125

/** KDP's spine width per page, in inches. */
export const SPINE_PER_PAGE: Record<Paper, number> = { CREAM: 0.0025, WHITE: 0.002252 }

/** KDP only allows text on the spine of books with more than this many pages. */
export const SPINE_TEXT_MIN_PAGES = 79

export const PRINT_DPI = 300

export interface CoverSpec {
  /** Spine width, inches. */
  spine: number
  /** Full wrap (back + spine + front, with bleed), inches. */
  width: number
  height: number
  widthPx: number
  heightPx: number
  spineText: boolean
}

/**
 * The paperback cover's size, from BOOK_PIPELINE.md: wrap width = bleed + trim + spine + trim + bleed,
 * height = bleed + trim + bleed, spine = pages × the paper's thickness per page.
 */
export function coverSpec(
  trimWidth: number,
  trimHeight: number,
  pages: number,
  paper: Paper,
): CoverSpec {
  const spine = pages * SPINE_PER_PAGE[paper]
  const width = BLEED + trimWidth + spine + trimWidth + BLEED
  const height = BLEED + trimHeight + BLEED
  return {
    spine,
    width,
    height,
    widthPx: Math.round(width * PRINT_DPI),
    heightPx: Math.round(height * PRINT_DPI),
    spineText: pages > SPINE_TEXT_MIN_PAGES,
  }
}

/** "12.52 in (318.0 mm)" */
export function inchesAndMm(inches: number): string {
  const rounded = Math.round(inches * 1000) / 1000
  // inches × 254 is tenths of a millimetre; rounding that avoids 234.95 → "234.9".
  return `${rounded} in (${(Math.round(inches * 254) / 10).toFixed(1)} mm)`
}
