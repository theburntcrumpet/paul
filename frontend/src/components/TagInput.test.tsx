import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { TagInput } from './TagInput'

function Harness({ initial = [], max }: { initial?: string[]; max?: number }) {
  const [tags, setTags] = useState(initial)
  return (
    <>
      <TagInput label="Tags" value={tags} onChange={setTags} max={max} />
      <output data-testid="value">{JSON.stringify(tags)}</output>
    </>
  )
}

const value = () => JSON.parse(screen.getByTestId('value').textContent ?? '[]') as string[]

describe('TagInput', () => {
  it('adds tags with Enter and comma, trimming spaces', async () => {
    render(<Harness />)
    const input = screen.getByLabelText('Tags')

    await userEvent.type(input, '  sci   fi {Enter}romance,')

    expect(value()).toEqual(['sci fi', 'romance'])
    expect(input).toHaveValue('')
  })

  it('keeps every tag when several are pasted at once', async () => {
    render(<Harness />)
    const input = screen.getByLabelText('Tags')

    await userEvent.click(input)
    await userEvent.paste('a, b, c, d')

    expect(value()).toEqual(['a', 'b', 'c'])
    expect(input).toHaveValue(' d')
  })

  it('skips case-insensitive duplicates and blanks', async () => {
    render(<Harness initial={['Comedy']} />)

    await userEvent.type(screen.getByLabelText('Tags'), 'comedy{Enter}   {Enter}')

    expect(value()).toEqual(['Comedy'])
  })

  it('adds what was typed when the field loses focus', async () => {
    render(<Harness />)

    await userEvent.type(screen.getByLabelText('Tags'), 'draft')
    await userEvent.tab()

    expect(value()).toEqual(['draft'])
  })

  it('removes tags by button or Backspace', async () => {
    render(<Harness initial={['one', 'two', 'three']} />)

    await userEvent.click(screen.getByRole('button', { name: 'Remove two' }))
    expect(value()).toEqual(['one', 'three'])

    await userEvent.type(screen.getByLabelText('Tags'), '{Backspace}')
    expect(value()).toEqual(['one'])
  })

  it('stops accepting tags at the limit', async () => {
    render(<Harness initial={['a']} max={2} />)

    await userEvent.type(screen.getByLabelText('Tags'), 'b{Enter}')

    expect(value()).toEqual(['a', 'b'])
    expect(screen.getByLabelText('Tags')).toBeDisabled()
  })
})
