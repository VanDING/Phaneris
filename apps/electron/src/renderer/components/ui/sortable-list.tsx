import * as React from 'react'
import { useReducedMotionConfig } from 'motion/react'
import { closestCenter } from '@dnd-kit/collision'
import { DragDropProvider, DragOverlay, type DragEndEvent } from '@dnd-kit/react'
import { isSortable, useSortable } from '@dnd-kit/react/sortable'
import { dragPointerSensor } from './drag-pointer-sensor'

const sensors = [dragPointerSensor]

export interface SortableItemData {
  /** Unique ID for this item (used as sortable key) */
  id: string
}

interface SortableListProps<T extends SortableItemData> {
  /** Array of items to render (must have unique `id` fields) */
  items: T[]
  /** Called with the new ordered array after a drop */
  onReorder: (items: T[]) => void
  /** Render function for each item. `isDragging` is true when this item is the ghost. */
  renderItem: (item: T, isDragging: boolean) => React.ReactNode
  /** Render the drag overlay content (floating clone). Falls back to renderItem. */
  renderOverlay?: (item: T) => React.ReactNode
  /** Show DragOverlay clone while dragging (default: true) */
  showOverlay?: boolean
  /** Additional className for the list container */
  className?: string
}

export function SortableList<T extends SortableItemData>({
  items,
  onReorder,
  renderItem,
  renderOverlay,
  showOverlay = true,
  className,
}: SortableListProps<T>) {
  const reduceMotion = useReducedMotionConfig()

  function handleDragEnd(event: DragEndEvent) {
    const { source, target } = event.operation
    if (event.canceled || !target || !isSortable(source)) return

    const oldIndex = items.findIndex(item => item.id === source.id)
    const newIndex = source.index === oldIndex ? items.findIndex(item => item.id === target.id) : source.index
    if (oldIndex < 0 || newIndex < 0 || newIndex >= items.length || oldIndex === newIndex) return
    onReorder(arrayMove(items, oldIndex, newIndex))
  }

  return (
    <DragDropProvider sensors={sensors} onDragEnd={handleDragEnd}>
      <div className={className}>
        {items.map((item, index) => (
          <SortableItemWrapper key={item.id} id={item.id} index={index} hideWhileDragging={showOverlay}
            render={dragging => renderItem(item, dragging)} />
        ))}
      </div>
      {showOverlay && (
        <DragOverlay dropAnimation={reduceMotion ? null : { duration: 250, easing: 'ease' }}
          style={{ zIndex: 'var(--z-floating-menu, 400)' }}>
          {source => {
            const item = items.find(candidate => candidate.id === source.id)
            return item ? (
              <div inert aria-hidden="true" className="sortable-overlay rounded-shape-md bg-background"
                style={{ boxShadow: '0 0 0 1px rgba(63, 63, 68, 0.05), 0px 15px 15px 0 rgba(34, 33, 81, 0.25)' }}>
                {(renderOverlay ?? renderItem)(item, false)}
              </div>
            ) : null
          }}
        </DragOverlay>
      )}
    </DragDropProvider>
  )
}

function SortableItemWrapper({ id, index, hideWhileDragging, render }: {
  id: string
  index: number
  hideWhileDragging: boolean
  render: (dragging: boolean) => React.ReactNode
}) {
  const { ref, isDragSource } = useSortable({ id, index, collisionDetector: closestCenter })
  // The navigation button keeps its Space and Enter bindings. The row's
  // context menu provides accessible reordering without a nested button.
  return (
    <div ref={ref} style={{ opacity: isDragSource && hideWhileDragging ? 0 : 1, cursor: isDragSource ? 'grabbing' : 'grab' }}>
      {render(isDragSource)}
    </div>
  )
}

export function arrayMove<T>(items: T[], from: number, to: number): T[] {
  const reordered = items.slice()
  const moved = reordered.splice(from, 1)
  reordered.splice(to, 0, ...moved)
  return reordered
}
