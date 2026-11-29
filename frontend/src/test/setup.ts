import 'fake-indexeddb/auto'
import '@testing-library/jest-dom'
import { clear } from 'idb-keyval'

// CodeMirror measures text with Range geometry, which jsdom doesn't implement.
const emptyRect = (): DOMRect =>
  ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
  }) as DOMRect
const emptyRectList = (): DOMRectList =>
  Object.assign([], { item: () => null }) as unknown as DOMRectList

Range.prototype.getBoundingClientRect ??= emptyRect
Range.prototype.getClientRects ??= emptyRectList
document.elementFromPoint ??= () => null

// Editor drafts live in IndexedDB; start every test with none. (Not afterEach: unmounting the
// editor at the end of a test rightly saves a draft of unsaved text.)
beforeEach(async () => {
  await clear()
})
