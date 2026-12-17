import { coverSpec, inchesAndMm } from './coverSpec'
import { fileSize } from './keys'

describe('coverSpec', () => {
  it('matches the published book: 108 pages on cream at 6 × 9 in', () => {
    const spec = coverSpec(6, 9, 108, 'CREAM')

    expect(spec.spine).toBeCloseTo(0.27, 6)
    expect(spec.width).toBeCloseTo(12.52, 6)
    expect(spec.height).toBeCloseTo(9.25, 6)
    expect(spec.widthPx).toBe(3756)
    expect(spec.heightPx).toBe(2775)
    expect(spec.spineText).toBe(true)
  })

  it('white paper is thinner, and short books get no spine text', () => {
    const spec = coverSpec(5, 8, 60, 'WHITE')

    expect(spec.spine).toBeCloseTo(0.13512, 6)
    expect(spec.width).toBeCloseTo(10.38512, 6)
    expect(spec.spineText).toBe(false)
  })

  it('formats inches with millimetres', () => {
    expect(inchesAndMm(12.52)).toBe('12.52 in (318.0 mm)')
    expect(inchesAndMm(0.13512)).toBe('0.135 in (3.4 mm)')
  })
})

describe('fileSize', () => {
  it('shows kilobytes below a megabyte', () => {
    expect(fileSize(48_000)).toBe('47 KB')
    expect(fileSize(100)).toBe('1 KB')
    expect(fileSize(1_258_291)).toBe('1.2 MB')
  })
})
