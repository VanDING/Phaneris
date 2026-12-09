import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { KanbanBoard } from '@/components/app-shell/kanban/KanbanBoard'
import { SortableList } from '@/components/ui/sortable-list'
import '@/index.css'

function Fixture() {
  const [items, setItems] = useState(['One', 'Two', 'Three'].map(id => ({ id })))
  const [activated, setActivated] = useState('')
  const [column, setColumn] = useState('todo')
  return <div style={{ padding: 20 }}>
    <output data-testid="order">{items.map(item => item.id).join(',')}</output>
    <output data-testid="activated">{activated}</output>
    <SortableList items={items} onReorder={setItems} className="w-[320px]"
      renderItem={item => <div style={{ height: 62, padding: 8, touchAction: 'none' }}>
        <button type="button" className="w-32 p-2" onClick={() => setActivated(item.id)}>{item.id}</button>
        <button type="button" data-no-dnd="true" className="w-20 p-2"
          onClick={() => setActivated('Action ' + item.id)}>Action {item.id}</button>
      </div>} />
    <output data-testid="column">{column}</output>
    <div data-testid="board" style={{ width: 640, height: 280 }}>
      <KanbanBoard columns={[{ id: 'todo', name: 'Todo column' }, { id: 'done', name: 'Done column' }]}
        tasks={[{ id: 'task', title: 'Movable task', statusId: 'todo', column, subtasks: [], isProcessing: false }]}
        projectsById={new Map()} statusesById={new Map()} statuses={[]} expandedTaskIds={new Set()}
        onMoveTask={(_id, destination) => setColumn(destination)} />
    </div>
  </div>
}

createRoot(document.getElementById('root')!).render(<Fixture />)
