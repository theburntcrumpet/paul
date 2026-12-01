import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type CharacterInput, type Position, type RelationshipType } from '../api/client'

export const castKey = (bookId: number) => ['cast', bookId] as const

/** A book's characters, relationships and graph layout, with the changes you can make. */
export function useCast(bookId: number) {
  const queryClient = useQueryClient()
  const cast = useQuery({ queryKey: castKey(bookId), queryFn: () => api.characters.cast(bookId) })
  const refresh = () => queryClient.invalidateQueries({ queryKey: castKey(bookId) })

  const create = useMutation({
    mutationFn: (input: CharacterInput) => api.characters.create(bookId, input),
    onSuccess: refresh,
  })
  const update = useMutation({
    mutationFn: ({ id, input }: { id: number; input: CharacterInput }) =>
      api.characters.update(bookId, id, input),
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.characters.delete(bookId, id),
    onSuccess: refresh,
  })
  const relate = useMutation({
    mutationFn: (r: { fromId: number; toId: number; type: RelationshipType; label?: string }) =>
      api.characters.relate(bookId, r.fromId, r.toId, r.type, r.label),
    onSuccess: refresh,
  })
  const unrelate = useMutation({
    mutationFn: (id: number) => api.characters.unrelate(bookId, id),
    onSuccess: refresh,
  })
  const saveLayout = useMutation({
    mutationFn: (positions: Record<string, Position>) =>
      api.characters.saveLayout(bookId, positions),
    onSuccess: refresh,
  })

  return { cast, create, update, remove, relate, unrelate, saveLayout }
}
