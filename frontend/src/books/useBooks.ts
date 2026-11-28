import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Book, type BookInput } from '../api/client'

export const BOOKS_KEY = ['books'] as const

export function useBooks() {
  return useQuery({ queryKey: BOOKS_KEY, queryFn: api.books.list })
}

export function useCreateBook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: BookInput) => api.books.create(input),
    onSuccess: (book) => {
      queryClient.setQueryData<Book[]>(BOOKS_KEY, (books) => [book, ...(books ?? [])])
      void queryClient.invalidateQueries({ queryKey: BOOKS_KEY })
    },
  })
}

export function useUpdateBook(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<BookInput>) => api.books.update(id, changes),
    onSuccess: (book) => {
      queryClient.setQueryData<Book[]>(BOOKS_KEY, (books) =>
        books?.map((b) => (b.id === book.id ? book : b)),
      )
      void queryClient.invalidateQueries({ queryKey: BOOKS_KEY })
    },
  })
}

export function useDeleteBook(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (confirm: string) => api.books.delete(id, confirm),
    onSuccess: () => {
      queryClient.setQueryData<Book[]>(BOOKS_KEY, (books) => books?.filter((b) => b.id !== id))
      void queryClient.invalidateQueries({ queryKey: BOOKS_KEY })
    },
  })
}
