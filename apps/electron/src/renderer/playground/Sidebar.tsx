import * as React from 'react'
import * as storage from '@/lib/local-storage'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CategoryGroup } from './registry'

interface SidebarProps {
  categories: CategoryGroup[]
  selectedId: string | null
  onSelect: (id: string) => void
}

export function Sidebar({ categories, selectedId, onSelect }: SidebarProps) {
  const [expandedCategories, setExpandedCategories] = React.useState<Set<string>>(() => {
    const saved = storage.get<string[]>(storage.KEYS.previewCategory, [])
    return new Set(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : [])
  })

  React.useEffect(() => {
    storage.set(storage.KEYS.previewCategory, [...expandedCategories])
  }, [expandedCategories])

  const toggleCategory = (name: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev)
      if (next.has(name)) {
        next.delete(name)
      } else {
        next.add(name)
      }
      return next
    })
  }

  return (
    <nav className="w-56 shrink-0 border-r border-border bg-background overflow-y-auto">
      <div className="p-3 space-y-1">
        {categories.map(category => {
          const isExpanded = expandedCategories.has(category.name)

          return (
            <div key={category.name}>
              {/* Category header */}
              <button
                onClick={() => toggleCategory(category.name)}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
              >
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 transition-transform',
                    isExpanded && 'rotate-90'
                  )}
                />
                {category.name}
                <span className="ml-auto text-[10px] font-normal opacity-60">
                  {category.components.length}
                </span>
              </button>

              {/* Component list */}
              {isExpanded && (
                <div className="ml-2 space-y-0.5">
                  {category.components.map(component => (
                    <button
                      key={component.id}
                      onClick={() => onSelect(component.id)}
                      className={cn(
                        'w-full text-left px-3 py-1.5 rounded-md text-sm transition-colors',
                        selectedId === component.id
                          ? 'bg-foreground/10 text-foreground font-medium'
                          : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground'
                      )}
                    >
                      {component.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </nav>
  )
}
