-- Turns the manuscript's markdown into the book's LaTeX commands (from BOOK_PIPELINE.md).
--   # Chapter 1 – 24th December  ->  \bookchapter{Chapter 1}{24th December}
--   ## Three Years Later         ->  \booksection{Three Years Later}
--   * * *                        ->  \scenebreak
-- Text is escaped, so a manuscript can't inject LaTeX. Images are replaced by their description,
-- so an export never reads files from the server.

local function escape(s)
  return (s:gsub('[\\{}$&#^_%%~]', function(c)
    if c == '\\' then return '\\textbackslash{}'
    elseif c == '^' then return '\\textasciicircum{}'
    elseif c == '~' then return '\\textasciitilde{}'
    else return '\\' .. c end
  end))
end

function Header(el)
  local t = pandoc.utils.stringify(el.content)
  if el.level == 1 then
    -- "Chapter 1 – 24th December": the part after the first spaced en dash is the italic subtitle.
    local num, sub = t:match('^(.-)%s+–%s+(.+)$')
    if not num then num, sub = t, '' end
    return pandoc.RawBlock('latex', '\\bookchapter{' .. escape(num) .. '}{' .. escape(sub) .. '}')
  end
  return pandoc.RawBlock('latex', '\\booksection{' .. escape(t) .. '}')
end

function HorizontalRule()
  return pandoc.RawBlock('latex', '\\scenebreak')
end

function Image(el)
  return el.caption
end
