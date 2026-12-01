import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  Position as Side,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  useNodesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useMemo, useState, type FormEvent } from 'react'
import type { Cast, Character, Position, Relationship, RelationshipType } from '../api/client'
import { Dialog } from '../components/Dialog'
import { Button, Field, FormError } from '../components/forms'
import { autoLayout, positionsFor } from './graphLayout'
import type { useCast } from './useCast'

type CastActions = ReturnType<typeof useCast>
type CharacterNode = Node<{ character: Character }, 'character'>

const EDGE_STYLE: Record<RelationshipType, { stroke: string; dash?: string; label?: string }> = {
  PARENT: { stroke: 'var(--color-ink)' },
  PARTNER: { stroke: 'var(--color-accent)', dash: '6 4', label: 'partners' },
  SIBLING: { stroke: '#6b7280', dash: '2 4', label: 'siblings' },
  FRIEND: { stroke: '#15803d', label: 'friends' },
  RIVAL: { stroke: '#b91c1c', label: 'rivals' },
  OTHER: { stroke: '#2563eb' },
}

function CharacterCard({ data }: NodeProps<CharacterNode>) {
  const { character } = data
  return (
    <div
      className="w-[180px] rounded-lg border border-line bg-paper px-3 py-2 shadow-sm"
      style={{ borderTop: `4px solid ${character.colour ?? 'var(--color-line)'}` }}
    >
      <Handle type="target" position={Side.Top} className="!size-3 !bg-accent" />
      <p className="truncate font-serif text-base leading-tight">{character.name}</p>
      {character.summary && <p className="truncate text-xs text-muted">{character.summary}</p>}
      <Handle type="source" position={Side.Bottom} className="!size-3 !bg-accent" />
    </div>
  )
}

const nodeTypes = { character: CharacterCard }

function toEdges(relationships: Relationship[]): Edge[] {
  return relationships.map((r) => {
    const style = EDGE_STYLE[r.type]
    return {
      id: String(r.id),
      source: String(r.fromId),
      target: String(r.toId),
      label: r.type === 'OTHER' ? r.label : style.label,
      ariaLabel: r.type === 'PARENT' ? undefined : r.type === 'OTHER' ? r.label : style.label,
      style: { stroke: style.stroke, strokeWidth: 2, strokeDasharray: style.dash },
      markerEnd:
        r.type === 'PARENT' ? { type: MarkerType.ArrowClosed, color: style.stroke } : undefined,
      type: r.type === 'PARENT' ? 'smoothstep' : 'default',
      data: { relationship: r },
    }
  })
}

/**
 * The cast as a graph: a family tree (parents above children) plus friendships, rivalries and
 * anything else. Drag cards to arrange them (saved for the book), drag from a card's bottom dot
 * to another card to relate them, click a line to remove it.
 */
export function RelationshipGraph(props: GraphProps) {
  if (props.cast.characters.length === 0) {
    return <p className="p-6 text-muted">Add characters in the list to see them here.</p>
  }
  // Start the graph afresh whenever the cast or saved layout changes on the server.
  const { characters, layout } = props.cast
  const key = JSON.stringify([characters.map((c) => [c.id, c.name, c.summary, c.colour]), layout])
  return <Graph key={key} {...props} />
}

interface GraphProps {
  cast: Cast
  actions: CastActions
  onOpenCharacter: (id: number) => void
}

function Graph({ cast, actions, onOpenCharacter }: GraphProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<CharacterNode>(
    (() => {
      const positions = positionsFor(cast.characters, cast.relationships, cast.layout)
      return cast.characters.map((c) => ({
        id: String(c.id),
        type: 'character' as const,
        position: positions[c.id],
        data: { character: c },
      }))
    })(),
  )
  const edges = useMemo(() => toEdges(cast.relationships), [cast.relationships])

  const [pending, setPending] = useState<{ from: Character; to: Character }>()
  const [removing, setRemoving] = useState<Relationship>()
  const byId = useMemo(
    () => new Map(cast.characters.map((c) => [String(c.id), c])),
    [cast.characters],
  )

  const save = (all: CharacterNode[]) => {
    const layout: Record<string, Position> = {}
    for (const n of all) layout[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) }
    actions.saveLayout.mutate(layout)
  }

  const onConnect = (c: Connection) => {
    const from = byId.get(c.source)
    const to = byId.get(c.target)
    if (from && to && from.id !== to.id) setPending({ from, to })
  }

  return (
    <div className="relative h-full min-h-[24rem]" aria-label="Relationship graph" role="figure">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_e, _node, dragged) => {
          const moved = new Map(dragged.map((n) => [n.id, n.position]))
          save(nodes.map((n) => ({ ...n, position: moved.get(n.id) ?? n.position })))
        }}
        onNodeDoubleClick={(_e, node) => onOpenCharacter(Number(node.id))}
        onConnect={onConnect}
        onEdgeClick={(_e, edge) =>
          setRemoving((edge.data as { relationship: Relationship }).relationship)
        }
        connectionMode={ConnectionMode.Loose}
        fitView
        minZoom={0.2}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <div className="absolute top-3 right-3 flex gap-2">
        <Button
          variant="secondary"
          className="bg-paper"
          onClick={() => {
            const tidy = autoLayout(cast.characters, cast.relationships)
            const next = nodes.map((n) => ({ ...n, position: tidy[n.id] }))
            setNodes(next)
            save(next)
          }}
        >
          Tidy up
        </Button>
      </div>
      <p className="pointer-events-none absolute bottom-3 left-14 hidden text-xs text-muted sm:block">
        Drag from a card’s dot to another card to relate them · click a line to remove it ·
        double-click a card to open it
      </p>

      {pending && (
        <RelateDialog
          from={pending.from}
          to={pending.to}
          actions={actions}
          onClose={() => setPending(undefined)}
        />
      )}
      <Dialog open={!!removing} title="Remove relationship?" onClose={() => setRemoving(undefined)}>
        {removing && (
          <div className="flex flex-col gap-4">
            <p>{describe(removing, byId)}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="min-h-11 rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800"
                onClick={() =>
                  actions.unrelate.mutate(removing.id, { onSuccess: () => setRemoving(undefined) })
                }
              >
                Remove
              </button>
              <Button variant="secondary" onClick={() => setRemoving(undefined)}>
                Keep
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  )
}

function describe(r: Relationship, byId: Map<string, Character>) {
  const a = byId.get(String(r.fromId))?.name ?? '?'
  const b = byId.get(String(r.toId))?.name ?? '?'
  switch (r.type) {
    case 'PARENT':
      return `${a} is ${b}’s parent.`
    case 'OTHER':
      return `${a} and ${b}: ${r.label}.`
    default:
      return `${a} and ${b} are ${EDGE_STYLE[r.type].label}.`
  }
}

type Choice = 'A_PARENT' | 'B_PARENT' | Exclude<RelationshipType, 'PARENT'>

function RelateDialog({
  from,
  to,
  actions,
  onClose,
}: {
  from: Character
  to: Character
  actions: CastActions
  onClose: () => void
}) {
  const [choice, setChoice] = useState<Choice>('A_PARENT')
  const [label, setLabel] = useState('')
  const options: { value: Choice; text: string }[] = [
    { value: 'A_PARENT', text: `${from.name} is ${to.name}’s parent` },
    { value: 'B_PARENT', text: `${to.name} is ${from.name}’s parent` },
    { value: 'PARTNER', text: 'Partners' },
    { value: 'SIBLING', text: 'Siblings' },
    { value: 'FRIEND', text: 'Friends' },
    { value: 'RIVAL', text: 'Rivals' },
    { value: 'OTHER', text: 'Something else…' },
  ]
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const rel =
      choice === 'A_PARENT'
        ? { fromId: from.id, toId: to.id, type: 'PARENT' as const }
        : choice === 'B_PARENT'
          ? { fromId: to.id, toId: from.id, type: 'PARENT' as const }
          : { fromId: from.id, toId: to.id, type: choice }
    actions.relate.mutate(
      { ...rel, label: choice === 'OTHER' ? label : '' },
      { onSuccess: onClose },
    )
  }
  return (
    <Dialog open title={`How are ${from.name} and ${to.name} related?`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">Relationship</legend>
          {options.map((o) => (
            <label key={o.value} className="flex min-h-10 items-center gap-2">
              <input
                type="radio"
                name="relation"
                value={o.value}
                checked={choice === o.value}
                onChange={() => setChoice(o.value)}
                className="accent-[var(--color-accent)]"
              />
              {o.text}
            </label>
          ))}
        </fieldset>
        {choice === 'OTHER' && (
          <Field
            label="Relationship"
            name="graph-label"
            placeholder="e.g. mentor"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        )}
        {actions.relate.error && <FormError>{actions.relate.error.message}</FormError>}
        <div className="flex gap-2">
          <Button
            type="submit"
            disabled={actions.relate.isPending || (choice === 'OTHER' && !label.trim())}
          >
            Relate them
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
