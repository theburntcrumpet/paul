import '@testing-library/jest-dom'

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
