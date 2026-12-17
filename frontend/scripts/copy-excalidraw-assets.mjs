// Copies Excalidraw's fonts into public/ so whiteboards never fetch them from a third-party CDN
// (privacy, and it works offline or on a private network). Runs before `dev` and `build`.
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'node_modules', '@excalidraw', 'excalidraw', 'dist', 'prod', 'fonts')
const target = join(root, 'public', 'excalidraw-assets', 'fonts')

if (!existsSync(source)) {
  console.error(`Excalidraw fonts not found at ${source}; run npm install first.`)
  process.exit(1)
}
mkdirSync(target, { recursive: true })
cpSync(source, target, { recursive: true })
console.log('Copied Excalidraw fonts to public/excalidraw-assets/fonts')
