-- EPUB export: images are replaced by their description, so an export never reads files from the
-- server. (The cover image is passed to pandoc separately.)
function Image(el)
  return el.caption
end
