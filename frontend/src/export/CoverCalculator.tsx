import { useId, useState } from 'react'
import type { ExportJob, ExportSettings, Paper, PdfResult } from '../api/client'
import { Field } from '../components/forms'
import { BLEED, coverSpec, inchesAndMm, PRINT_DPI, SPINE_TEXT_MIN_PAGES } from './coverSpec'

/**
 * KDP's paperback cover size: the full wrap and spine width from the page count. Filled in from
 * the newest PDF export; the page count can be changed to try other lengths.
 */
export function CoverCalculator({
  settings,
  latestPdf,
}: {
  settings: ExportSettings
  latestPdf: ExportJob | undefined
}) {
  const pdf = latestPdf?.result as PdfResult | undefined
  const trimId = pdf?.trimSize ?? settings.options.trimSize
  const trim = settings.trimSizes.find((t) => t.id === trimId) ?? settings.trimSizes[0]
  const [paper, setPaper] = useState<Paper>(pdf?.paper ?? settings.options.paper)
  const [pagesText, setPagesText] = useState(pdf ? String(pdf.pageCount) : '')
  const paperId = useId()
  const pages = Number(pagesText)
  const valid = Number.isInteger(pages) && pages > 0 && pages <= 2000
  const spec = valid ? coverSpec(trim.width, trim.height, pages, paper) : null

  return (
    <div className="mt-3 rounded-lg border border-line p-4 text-sm">
      <p className="text-muted">
        {pdf
          ? `From your newest PDF: ${trim.label}, ${pdf.pageCount} pages.`
          : `Export the PDF to fill in the page count, or enter it below (${trim.label}).`}
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <div className="w-32">
          <Field
            label="Pages"
            name="pages"
            inputMode="numeric"
            value={pagesText}
            onChange={(e) => setPagesText(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={paperId} className="text-sm font-medium">
            Paper
          </label>
          <select
            id={paperId}
            value={paper}
            onChange={(e) => setPaper(e.target.value as Paper)}
            className="min-h-11 rounded-md border border-line bg-transparent px-2"
          >
            <option value="CREAM">Cream</option>
            <option value="WHITE">White</option>
          </select>
        </div>
      </div>
      {spec && (
        <dl aria-label="Cover size" className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted">Spine width</dt>
          <dd>{inchesAndMm(spec.spine)}</dd>
          <dt className="text-muted">Full cover</dt>
          <dd>
            {inchesAndMm(spec.width)} × {inchesAndMm(spec.height)}
          </dd>
          <dt className="text-muted">At {PRINT_DPI} DPI</dt>
          <dd>
            {spec.widthPx} × {spec.heightPx} px
          </dd>
        </dl>
      )}
      {spec && (
        <ul className="mt-3 list-disc pl-5 text-muted">
          <li>
            Back cover, spine and front cover side by side, with {BLEED} in of bleed on every
            outside edge. Export it as a single-page PDF.
          </li>
          <li>
            Keep the bottom right of the back cover (about 2 × 1.2 in, 0.25 in in from the edges)
            clear for KDP’s barcode.
          </li>
          <li>
            {spec.spineText
              ? 'Spine text is allowed.'
              : `KDP only allows spine text on books with more than ${SPINE_TEXT_MIN_PAGES} pages.`}
          </li>
        </ul>
      )}
    </div>
  )
}
