import * as React from 'react'
import type {
  ColumnFiltersState,
  ColumnSizingState,
  SortingState,
  PaginationState,
  ExpandedState,
} from '@tanstack/react-table'
import { flexRender, useTable } from '@tanstack/react-table'
import { dataTableFeatures } from './data-table-features'
import type { ColumnDef, Column, Row, TableInstance, RowData } from './data-table-features'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

interface DataTableProps<TData extends RowData> {
  columns: ColumnDef<TData>[]
  data: TData[]
  /** Global filter value (searches across all columns) */
  globalFilter?: string
  /** Column ID to apply column-specific filter to */
  filterColumn?: string
  /** Column-specific filter value */
  filterValue?: string
  /** Custom class for the table container */
  className?: string
  /** Empty state content */
  emptyContent?: React.ReactNode
  /** Callback to get table instance for external control */
  onTableReady?: (table: TableInstance<TData>) => void
  /** Skip the border wrapper (when parent provides it) */
  noBorder?: boolean
  /** Skip the table overflow wrapper (required for sticky headers) */
  noWrapper?: boolean
  /** Bounded scroll container for a large table with uniform, single-line rows. */
  rowViewport?: React.RefObject<HTMLDivElement | null>
  /** Enable pagination */
  pagination?: boolean
  /** Page size when pagination is enabled (default: 50) */
  pageSize?: number
  /**
   * Enable tree/hierarchical rows. Provide a function that returns child rows.
   * When set, rows can be expanded/collapsed. All rows start expanded by default.
   */
  getSubRows?: (row: TData) => TData[] | undefined
  /** Initial expanded state (default: all expanded when getSubRows is provided) */
  defaultExpanded?: boolean
}

// Slice the final row model, so sorting and filtering still see the entire list.
// Measure a real row to follow the active theme, font scale and window zoom.
function useRowWindow(viewport: React.RefObject<HTMLDivElement | null> | undefined, count: number) {
  const body = React.useRef<HTMLTableSectionElement>(null)
  const [range, setRange] = React.useState({ start: 0, end: 16, height: 48 })
  const enabled = !!viewport && count > 40
  const start = enabled ? Math.min(range.start, Math.max(0, count - 1)) : 0
  const end = enabled ? Math.min(range.end, count) : count
  // The scroll container belongs to the parent. Its ref is attached after this
  // table's layout effects, so subscribe once the whole tree has committed.
  React.useEffect(() => {
    const port = viewport?.current
    const section = body.current
    if (!enabled || !port || !section) return
    let height = 0
    const update = () => {
      if (!height) return
      const first = Math.floor(port.scrollTop / height)
      const start = Math.max(0, first - 5)
      const end = first + Math.ceil(port.clientHeight / height) + 5
      setRange(prev => prev.start === start && prev.end === end && prev.height === height
        ? prev : { start, end, height })
    }
    const measure = () => {
      const row = section.querySelector('tr[data-slot="table-row"]')
      height = row?.getBoundingClientRect().height ?? 0
      update()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(port)
    observer.observe(section)
    port.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      port.removeEventListener('scroll', update)
    }
  }, [enabled, viewport, count])
  return { body, start, end, height: range.height, enabled }
}

export function DataTable<TData extends RowData>({
  columns,
  data,
  globalFilter,
  filterValue,
  filterColumn,
  className,
  emptyContent,
  onTableReady,
  noBorder = false,
  noWrapper = false,
  rowViewport,
  pagination: paginationEnabled = false,
  pageSize = 50,
  getSubRows,
  defaultExpanded = true,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
  const [columnSizing, setColumnSizing] = React.useState<ColumnSizingState>({})
  const [internalGlobalFilter, setInternalGlobalFilter] = React.useState('')
  const [pagination, setPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  })
  // Tree expand state: default to all expanded when getSubRows is provided
  const [expanded, setExpanded] = React.useState<ExpandedState>(
    getSubRows && defaultExpanded ? true : {}
  )

  // Sync external global filter and reset pagination
  React.useEffect(() => {
    if (globalFilter !== undefined) {
      setInternalGlobalFilter(globalFilter)
      // Reset to first page when filter changes
      if (paginationEnabled) {
        setPagination(prev => ({ ...prev, pageIndex: 0 }))
      }
    }
  }, [globalFilter, paginationEnabled])

  // Update column filter when filterValue changes
  React.useEffect(() => {
    if (filterColumn && filterValue !== undefined) {
      setColumnFilters([{ id: filterColumn, value: filterValue }])
    } else if (filterColumn) {
      setColumnFilters([])
    }
  }, [filterValue, filterColumn])

  const table = useTable({
    features: dataTableFeatures,
    data,
    columns,
    manualPagination: !paginationEnabled,
    manualExpanding: !getSubRows,
    getSubRows,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnSizingChange: setColumnSizing,
    onGlobalFilterChange: setInternalGlobalFilter,
    ...(paginationEnabled && { onPaginationChange: setPagination }),
    ...(getSubRows && { onExpandedChange: setExpanded }),
    globalFilterFn: 'includesString',
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      sorting,
      columnFilters,
      columnSizing,
      globalFilter: internalGlobalFilter,
      ...(paginationEnabled && { pagination }),
      ...(getSubRows && { expanded }),
    },
  })

  // Expose table instance
  React.useEffect(() => {
    onTableReady?.(table)
  }, [table, onTableReady])

  const rows = table.getRowModel().rows
  const { body, start, end, height, enabled } = useRowWindow(rowViewport, rows.length)
  const visibleRows = enabled ? rows.slice(start, end) : rows
  const spacer = (length: number) => length > 0 && (
    <tr aria-hidden="true" style={{ height: length * height }}><td colSpan={columns.length} /></tr>
  )
  const tableContent = (
    <Table noWrapper={noWrapper} aria-rowcount={enabled ? rows.length + 1 : undefined}>
      <TableHeader>
        {table.getHeaderGroups().map((headerGroup) => (
          <TableRow key={headerGroup.id}>
            {headerGroup.headers.map((header) => {
              const meta = header.column.columnDef.meta as
                | { fillWidth?: boolean; truncate?: boolean; maxWidth?: string }
                | undefined
              const minSize = header.column.columnDef.minSize
              const currentSize = header.getSize()
              // Only apply explicit width if user has resized or there's a minSize
              const hasResized = columnSizing[header.id] !== undefined
              return (
                <TableHead
                  key={header.id}
                  className={cn(meta?.fillWidth && 'w-full')}
                  style={{
                    width: hasResized ? currentSize : undefined,
                    minWidth: minSize,
                    maxWidth: meta?.maxWidth,
                  }}
                >
                  <div className="flex items-center">
                    <div className="flex-1">
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                    </div>
                    {header.column.getCanResize() && (
                      <div
                        onMouseDown={header.getResizeHandler()}
                        onTouchStart={header.getResizeHandler()}
                        className={cn(
                          'absolute right-0 top-0 h-full w-1 cursor-col-resize select-none touch-none',
                          'opacity-0 hover:opacity-100 transition-opacity',
                          'bg-border',
                          header.column.getIsResizing() && 'opacity-100 bg-accent'
                        )}
                      />
                    )}
                  </div>
                </TableHead>
              )
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody ref={body}>
        {spacer(start)}
        {rows.length ? (
          visibleRows.map((row, index) => (
            <TableRow
              key={row.id}
              aria-rowindex={enabled ? start + index + 2 : undefined}
              data-state={row.getIsSelected() && 'selected'}
            >
              {row.getVisibleCells().map((cell) => {
                const meta = cell.column.columnDef.meta as
                  | { fillWidth?: boolean; truncate?: boolean; maxWidth?: string }
                  | undefined
                const minSize = cell.column.columnDef.minSize
                const currentSize = cell.column.getSize()
                const hasResized = columnSizing[cell.column.id] !== undefined
                return (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      meta?.fillWidth && 'w-full',
                      meta?.truncate && 'overflow-hidden'
                    )}
                    style={{
                      width: hasResized ? currentSize : undefined,
                      minWidth: minSize,
                      maxWidth: meta?.maxWidth,
                    }}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                )
              })}
            </TableRow>
          ))
        ) : (
          <TableRow>
            <TableCell
              colSpan={columns.length}
              className="h-24 text-center"
            >
              {emptyContent ?? 'No results.'}
            </TableCell>
          </TableRow>
        )}
        {spacer(rows.length - end)}
      </TableBody>
    </Table>
  )

  const paginationControls = paginationEnabled && table.getPageCount() > 1 && (
    <div className="flex items-center justify-between px-2 py-3 border-t border-border">
      <div className="text-body text-muted-foreground">
        {table.getFilteredRowModel().rows.length} total
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => table.previousPage()}
          disabled={!table.getCanPreviousPage()}
        >
          Previous
        </Button>
        <span className="text-body text-muted-foreground">
          Page {table.state.pagination.pageIndex + 1} of {table.getPageCount()}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => table.nextPage()}
          disabled={!table.getCanNextPage()}
        >
          Next
        </Button>
      </div>
    </div>
  )

  if (noBorder) {
    return (
      <div className={cn('w-full', className)}>
        {tableContent}
        {paginationControls}
      </div>
    )
  }

  return (
    <div className={cn('w-full', className)}>
      <div className="rounded-md border">
        {tableContent}
        {paginationControls}
      </div>
    </div>
  )
}

/**
 * Sortable column header component
 * Use in column definitions: header: ({ column }) => <SortableHeader column={column} title="Name" />
 */
interface SortableHeaderProps<TData extends RowData, TValue> {
  column: Column<TData, TValue>
  title: string
  className?: string
}

export function SortableHeader<TData extends RowData, TValue>({
  column,
  title,
  className,
}: SortableHeaderProps<TData, TValue>) {
  return (
    <Button
      variant="ghost"
      onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
      className={cn('w-full justify-start p-1.5 pl-2.5', className)}
    >
      {title}
    </Button>
  )
}

export type { ColumnDef, Column, Row, TableInstance }
