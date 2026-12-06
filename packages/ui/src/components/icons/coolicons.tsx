/*! @license coolicons by Kryston Schwarze
MIT License

Copyright (c) 2026 Kryston Schwarze

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { createUiIcon } from './create-ui-icon'
export type { LucideIcon, LucideProps } from 'lucide-react'

export const Activity = /* @__PURE__ */ createUiIcon(
  'activity',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12c1.792 0 3.403-1.208 4-3l2-6l6 18l2-6c.597-1.792 2.208-3 4-3"/>,
)

export const AlertCircle = /* @__PURE__ */ createUiIcon(
  'circle-warning',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 8v5m0 3h.01"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-4v5m0 3h.01"/>
  </g>,
)
export { AlertCircle as CircleAlert }

export const AlertTriangle = /* @__PURE__ */ createUiIcon(
  'triangle-warning',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 9v4m0 3h.01"/>
    <path d="m14.986 5.675l5.5 9C21.912 17.007 20.233 20 17.5 20h-11c-2.733 0-4.412-2.993-2.986-5.325l5.5-9c1.364-2.233 4.608-2.233 5.972 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m14.986 5.675l5.5 9A3.499 3.499 0 0 1 17.5 20h-11a3.499 3.499 0 0 1-2.986-5.325l5.5-9a3.5 3.5 0 0 1 5.972 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m14.986 5.675l5.5 9C21.912 17.007 20.233 20 17.5 20h-11c-2.733 0-4.412-2.993-2.986-5.325l5.5-9c1.364-2.233 4.608-2.233 5.972 0M12 9v4m0 3h.01"/>
  </g>,
)
export { AlertTriangle as TriangleAlert }

export const AppWindow = /* @__PURE__ */ createUiIcon(
  'window',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 8h18"/>
    <path d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zm0 0h18"/>
  </g>,
)

export const Archive = /* @__PURE__ */ createUiIcon(
  'archive',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 6a2 2 0 0 1 2-2h14a2 2 0 1 1 0 4H5a2 2 0 0 1-2-2"/>
    <path d="M5 8v8a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V8m-9 4h4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 4h14a2 2 0 1 1 0 4H5a2 2 0 1 1 0-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 8v8a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V8m-9 4h4M3 6a2 2 0 0 1 2-2h14a2 2 0 1 1 0 4H5a2 2 0 0 1-2-2"/>
  </g>,
)

export const ArchiveRestore = /* @__PURE__ */ createUiIcon(
  'archive-restore',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m15 14l-3-3l-3 3m3-3v6"/>
    <path d="M3 6a2 2 0 0 1 2-2h14a2 2 0 1 1 0 4H5a2 2 0 0 1-2-2m2 2v8a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V8"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 4h14a2 2 0 1 1 0 4H5a2 2 0 1 1 0-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 6a2 2 0 0 1 2-2h14a2 2 0 1 1 0 4H5a2 2 0 0 1-2-2m2 2v8a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V8m-4 6l-3-3l-3 3m3-3v6"/>
  </g>,
)

export const ArrowLeft = /* @__PURE__ */ createUiIcon(
  'arrow-left',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m10 7l-5 5l5 5m-5-5h14"/>,
)

export const ArrowLeftRight = /* @__PURE__ */ createUiIcon(
  'arrow-left-right',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 4L5 8l4 4M5 8h14m-4 12l4-4l-4-4m4 4H5"/>,
)

export const ArrowRight = /* @__PURE__ */ createUiIcon(
  'arrow-right',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m14 17l5-5l-5-5m5 5H5"/>,
)

export const ArrowUp = /* @__PURE__ */ createUiIcon(
  'arrow-up',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m17 10l-5-5l-5 5m5-5v14"/>,
)

export const ArrowUpDown = /* @__PURE__ */ createUiIcon(
  'arrow-down-up',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m4 15l4 4l4-4m-4 4V5m12 4l-4-4l-4 4m4-4v14"/>,
)

export const ArrowUpRight = /* @__PURE__ */ createUiIcon(
  'arrow-up-right',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M10 7h7v7m0-7L7 17"/>,
)

export const Atom = /* @__PURE__ */ createUiIcon(
  'atom',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M11 12a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
    <path d="M20 20c-2.21 2.21-7.582.418-12-4S1.79 6.21 4 4s7.582-.418 12 4s6.21 9.79 4 12m0-16c2.21 2.21.418 7.582-4 12s-9.79 6.21-12 4s-.418-7.582 4-12s9.79-6.21 12-4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 19.157C8.722 21.122 5.566 21.566 4 20s-1.122-4.722.843-8C2.878 8.722 2.434 5.566 4 4s4.722-1.122 8 .843c3.278-1.965 6.434-2.409 8-.843s1.122 4.722-.843 8c1.965 3.278 2.409 6.434.843 8s-4.722 1.122-8-.843"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M20 20c-2.21 2.21-7.582.418-12-4S1.79 6.21 4 4s7.582-.418 12 4s6.21 9.79 4 12m0-16c2.21 2.21.418 7.582-4 12s-9.79 6.21-12 4s-.418-7.582 4-12s9.79-6.21 12-4m-9 8a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
)

export const Ban = /* @__PURE__ */ createUiIcon(
  'circle-slash',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m6 6l12 12"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m3-6l12 12"/>
  </g>,
)
export { Ban as CircleSlash }

export const Blocks = /* @__PURE__ */ createUiIcon(
  'blocks',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M14 5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2Z"/>
    <path d="M10 14h5a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2zm0 0v7m-7-7h7"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M16 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2m-1 11a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v5Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M10 14h5a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2zm0 0v7m-7-7h7m4-9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2Z"/>
  </g>,
)

export const Bold = /* @__PURE__ */ createUiIcon(
  'bold',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 11h8a4 4 0 1 1 0 8H6V5h6a3 3 0 0 1 0 6"/>,
)

export const BookOpen = /* @__PURE__ */ createUiIcon(
  'book-open',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 20V9a4 4 0 0 1 4-4h1a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3h-1c-1.28 0-2.36.36-3 1zm0 0V9a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v5a3 3 0 0 0 3 3h1c1.28 0 2.36.36 3 1z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M13 19v-9l-1-1a4 4 0 0 1 4-4h1a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3h-1c-1.041 0-2.236.237-3 1ZM8 5a4 4 0 0 1 4 4l-1 1v9l-1-1c-.764-.763-1.959-1-3-1H6a3 3 0 0 1-3-3V9a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 20V9a4 4 0 0 1 4-4h1a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3h-1c-1.28 0-2.36.36-3 1zm0 0V9a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v5a3 3 0 0 0 3 3h1c1.28 0 2.36.36 3 1z"/>
  </g>,
)

export const Bot = /* @__PURE__ */ createUiIcon(
  'robot',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 13v2m6-2v2"/>
    <path d="M5 13a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4Zm7-4V5m-1-1a1 1 0 1 0 2 0a1 1 0 0 0-2 0M5 15H3m16 0h2"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 5a1 1 0 1 1 0-2a1 1 0 0 1 0 2M9 9h6a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 13a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4Zm7-4V5m-1-1a1 1 0 1 0 2 0a1 1 0 0 0-2 0M5 15H3m16 0h2M9 13v2m6-2v2"/>
  </g>,
)

export const Bug = /* @__PURE__ */ createUiIcon(
  'bug',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 11L4 8m3 5H3m5 3l-3 3m12-8l3-3m-3 5h4m-5 3l3 3"/>
    <path d="M17 13V9a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v4a5 5 0 0 0 10 0M9 7a3 3 0 0 1 6 0m-3 4v7"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 7a3 3 0 1 1 6 0a2 2 0 0 1 2 2v4a5 5 0 0 1-10 0V9a2 2 0 0 1 2-2"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M17 13V9a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v4a5 5 0 0 0 10 0M9 7a3 3 0 0 1 6 0m-3 4v7m-5-7L4 8m3 5H3m5 3l-3 3m12-8l3-3m-3 5h4m-5 3l3 3"/>
  </g>,
)

export const Building2 = /* @__PURE__ */ createUiIcon(
  'building-office',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10 21v-2a2 2 0 1 1 4 0v2"/>
    <path d="M4 21V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v12M3 21h18M8 9v4m4-4v4m4-4v4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 21V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v12Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 21V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v12M3 21h18M8 9v4m4-4v4m4-4v4m-6 8v-2a2 2 0 1 1 4 0v2"/>
  </g>,
)

export const Calendar = /* @__PURE__ */ createUiIcon(
  'calendar',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 3v2m8-2v2"/>
    <path d="M4 9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm0 0h16"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 9h16v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm0 0h16M8 3v2m8-2v2"/>
  </g>,
)

export const CalendarDays = /* @__PURE__ */ createUiIcon(
  'calendar-days',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 13h.01M8 17h.01M12 13h.01M12 17h.01M16 13h.01M16 17h.01"/>
    <path d="M4 9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm4-6v2m8-2v2M4 9h16"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 9h16v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm4-6v2m8-2v2M4 9h16M8 13h.01M8 17h.01M12 13h.01M12 17h.01M16 13h.01M16 17h.01"/>
  </g>,
)

export const CalendarOff = /* @__PURE__ */ createUiIcon(
  'calendar-off',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M16 3v2M2 2l20 20"/>
    <path d="M19.284 19.284A4 4 0 0 1 16 21H8a4 4 0 0 1-4-4V9c0-1.36.679-2.561 1.716-3.284M11 5h5a4 4 0 0 1 4 4v5M4 9h5m6 0h5"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M19.284 19.284A3.98 3.98 0 0 1 16 21H8a4 4 0 0 1-4-4V9h5ZM15 9h5v5Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19.284 19.284A4 4 0 0 1 16 21H8a4 4 0 0 1-4-4V9c0-1.36.679-2.561 1.716-3.284M11 5h5a4 4 0 0 1 4 4v5M4 9h5m6 0h5m-4-6v2M2 2l20 20"/>
  </g>,
)

export const Camera = /* @__PURE__ */ createUiIcon(
  'camera',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 13a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
    <path d="m7 7l2-2c.64-.64 1.36-1 2-1h2c.64 0 1.36.36 2 1l2 2a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-5a4 4 0 0 1 4-4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 5c.521-.52 1.237-1 2-1h2c.763 0 1.479.48 2 1l2 2a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-5a4 4 0 0 1 4-4Zm3 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m7 7l2-2c.64-.64 1.36-1 2-1h2c.64 0 1.36.36 2 1l2 2a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-5a4 4 0 0 1 4-4m2 6a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
  </g>,
)

export const CaretDown = /* @__PURE__ */ createUiIcon(
  'caret-down',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 10h8l-4 4Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M8 10h8l-4 4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 10h8l-4 4Z"/>
  </g>,
)

export const CaretUp = /* @__PURE__ */ createUiIcon(
  'caret-up',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 14l4-4l4 4Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m8 14l4-4l4 4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 14l4-4l4 4Z"/>
  </g>,
)

export const CaretUpDown = /* @__PURE__ */ createUiIcon(
  'caret-up-down',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 10l4-4l4 4Zm0 4h8l-4 4Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m12 6l4 4H8Zm0 12l-4-4h8Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 10l4-4l4 4Zm0 4h8l-4 4Z"/>
  </g>,
)

export const Check = /* @__PURE__ */ createUiIcon(
  'check',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m6 12l4 4l8-8"/>,
)
export { Check as CheckIcon }

export const CheckCheck = /* @__PURE__ */ createUiIcon(
  'check-all',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m9 12l4 4l8-8M3 12l4 4m6-6l2-2"/>,
)

export const CheckCircle = /* @__PURE__ */ createUiIcon(
  'circle-check',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m8 12l3 3l5-6"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m5 0l3 3l5-6"/>
  </g>,
)
export { CheckCircle as CheckCircle2, CheckCircle as CircleCheck }

export const CheckSquare = /* @__PURE__ */ createUiIcon(
  'square-check',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m8 12l3 3l5-6"/>
    <path d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm5 5l3 3l5-6"/>
  </g>,
)

export const ChevronDown = /* @__PURE__ */ createUiIcon(
  'chevron-down',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 10l4 4l4-4"/>,
)
export { ChevronDown as ChevronDownIcon }

export const ChevronLeft = /* @__PURE__ */ createUiIcon(
  'chevron-left',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m14 8l-4 4l4 4"/>,
)
export { ChevronLeft as ChevronLeftIcon }

export const ChevronRight = /* @__PURE__ */ createUiIcon(
  'chevron-right',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m10 16l4-4l-4-4"/>,
)
export { ChevronRight as ChevronRightIcon }

export const ChevronUp = /* @__PURE__ */ createUiIcon(
  'chevron-up',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m16 14l-4-4l-4 4"/>,
)

export const ChevronsUp = /* @__PURE__ */ createUiIcon(
  'chevron-double-up',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m16 11l-4-4l-4 4m8 6l-4-4l-4 4"/>,
)

export const Circle = /* @__PURE__ */ createUiIcon(
  'circle',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
)
export { Circle as CircleIcon }

export const ClipboardPaste = /* @__PURE__ */ createUiIcon(
  'paste',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 11v6m-3-3l3 3l3-3"/>
    <path d="M9 5a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9a4 4 0 0 0-4-4M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M19 13v4a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 5a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9a4 4 0 0 0-4-4M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2m-3 6v6m-3-3l3 3l3-3"/>
  </g>,
)

export const Clock = /* @__PURE__ */ createUiIcon(
  'clock',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 7v5h5"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-5v5h5"/>
  </g>,
)

export const Clock3 = /* @__PURE__ */ createUiIcon(
  'clock-3',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 7v5h5"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-5v5h5"/>
  </g>,
)

export const Cloud = /* @__PURE__ */ createUiIcon(
  'cloud',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7 19A5 5 0 0 1 7 9c2-7 11-6 11 2a4 4 0 1 1 0 8Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M7 19A5 5 0 0 1 7 9c2-7 11-6 11 2a4 4 0 0 1 0 8Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7 19A5 5 0 0 1 7 9c2-7 11-6 11 2a4 4 0 1 1 0 8Z"/>
  </g>,
)

export const CloudOff = /* @__PURE__ */ createUiIcon(
  'cloud-off',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m2 3l19 19"/>
    <path d="M18 19H7A5 5 0 0 1 7 9q.112-.39.252-.748m2.726-3.274C13.338 3.11 18 5.242 18 11a4 4 0 0 1 3.646 5.647"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9.978 4.978C13.337 3.11 18 5.242 18 11a4 4 0 0 1 3.646 5.646ZM7 19A5 5 0 0 1 7 9q.108-.38.252-.748L18 19Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M18 19H7A5 5 0 0 1 7 9q.112-.39.252-.748m2.726-3.274C13.338 3.11 18 5.242 18 11a4 4 0 0 1 3.646 5.647M2 3l19 19"/>
  </g>,
)

export const CloudUpload = /* @__PURE__ */ createUiIcon(
  'cloud-upload',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m15 13l-3-3l-3 3m3-3v6"/>
    <path d="M7 19A5 5 0 0 1 7 9c2-7 11-6 11 2a4 4 0 1 1 0 8Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M7 19A5 5 0 0 1 7 9c2-7 11-6 11 2a4 4 0 0 1 0 8Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7 19A5 5 0 0 1 7 9c2-7 11-6 11 2a4 4 0 1 1 0 8Zm8-6l-3-3l-3 3m3-3v6"/>
  </g>,
)

export const Code = /* @__PURE__ */ createUiIcon(
  'code',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m15 7l5 5l-5 5m-6 0l-5-5l5-5"/>,
)

export const Coins = /* @__PURE__ */ createUiIcon(
  'coins',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M18 11a5 5 0 1 1-7 7"/>
    <path d="M4 9a5 5 0 1 0 10 0A5 5 0 0 0 4 9"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 14a5 5 0 1 1 .001-10.001A5 5 0 0 1 9 14"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 9a5 5 0 1 0 10 0A5 5 0 0 0 4 9m14 2a5 5 0 1 1-7 7"/>
  </g>,
)

export const Columns2 = /* @__PURE__ */ createUiIcon(
  'columns',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 7a3 3 0 0 1 6 0v10a3 3 0 0 1-6 0Zm10 0a3 3 0 0 1 6 0v10a3 3 0 0 1-6 0Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M10 7v10a3 3 0 1 1-6 0V7a3 3 0 1 1 6 0m10 0v10a3 3 0 1 1-6 0V7a3 3 0 1 1 6 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 7a3 3 0 0 1 6 0v10a3 3 0 0 1-6 0Zm10 0a3 3 0 0 1 6 0v10a3 3 0 0 1-6 0Z"/>
  </g>,
)

export const Columns3 = /* @__PURE__ */ createUiIcon(
  'kanban',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 7v7m4-7v4m4-4v9"/>
    <path d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm5 0v7m4-7v4m4-4v9"/>
  </g>,
)

export const Copy = /* @__PURE__ */ createUiIcon(
  'copy',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 3h10a4 4 0 0 1 4 4v10"/>
    <path d="M3 11a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 11a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 11a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm4-8h10a4 4 0 0 1 4 4v10"/>
  </g>,
)

export const CornerDownRight = /* @__PURE__ */ createUiIcon(
  'arrow-turn-down-right',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m12 21l5-5l-5-5M7 3v9a4 4 0 0 0 4 4h6"/>,
)

export const Cpu = /* @__PURE__ */ createUiIcon(
  'cpu',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10 12a2 2 0 1 1 4 0a2 2 0 0 1-4 0"/>
    <path d="M6 10a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4Zm4-7v3m0 12v3M3 10h3m12 0h3m-7-7v3m0 12v3M3 14h3m12 0h3"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M10 6h4a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 10a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4Zm4-7v3m0 12v3M3 10h3m12 0h3m-7-7v3m0 12v3M3 14h3m12 0h3m-11-2a2 2 0 1 1 4 0a2 2 0 0 1-4 0"/>
  </g>,
)

export const CreditCard = /* @__PURE__ */ createUiIcon(
  'credit-card',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 15h4"/>
    <path d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm0 0h18"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm0 0h18M7 15h4"/>
  </g>,
)

export const Database = /* @__PURE__ */ createUiIcon(
  'database',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M6 12c0 1.657 2.686 3 6 3s6-1.343 6-3"/>
    <path d="M6 7c0 1.657 2.686 3 6 3s6-1.343 6-3s-2.686-3-6-3s-6 1.343-6 3m0 0v10c0 1.657 2.686 3 6 3s6-1.343 6-3V7"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 10c-3.314 0-6-1.343-6-3s2.686-3 6-3s6 1.343 6 3s-2.686 3-6 3"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 7c0 1.657 2.686 3 6 3s6-1.343 6-3s-2.686-3-6-3s-6 1.343-6 3m0 0v10c0 1.657 2.686 3 6 3s6-1.343 6-3V7M6 12c0 1.657 2.686 3 6 3s6-1.343 6-3"/>
  </g>,
)

export const DatabaseZap = /* @__PURE__ */ createUiIcon(
  'database-zap-corner',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m19 13l-4 4h5l-4 4"/>
    <path d="M3 6c0 1.657 2.686 3 6 3s6-1.343 6-3s-2.686-3-6-3s-6 1.343-6 3m0 0v10c0 1.657 2.686 3 6 3m6-13v3M3 11c0 1.657 2.686 3 6 3"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 9C5.686 9 3 7.657 3 6s2.686-3 6-3s6 1.343 6 3s-2.686 3-6 3"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 6c0 1.657 2.686 3 6 3s6-1.343 6-3s-2.686-3-6-3s-6 1.343-6 3m0 0v10c0 1.657 2.686 3 6 3m6-13v3M3 11c0 1.657 2.686 3 6 3m10-1l-4 4h5l-4 4"/>
  </g>,
)

export const Diamond = /* @__PURE__ */ createUiIcon(
  'diamond',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m17 18l-2 2a4.243 4.243 0 0 1-6 0l-5-5a4.243 4.243 0 0 1 0-6l5-5a4.243 4.243 0 0 1 6 0l5 5a4.243 4.243 0 0 1 0 6z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M15 20a4.24 4.24 0 0 1-6 0l-5-5a4.24 4.24 0 0 1 0-6l5-5a4.24 4.24 0 0 1 6 0l5 5a4.24 4.24 0 0 1 0 6Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m17 18l-2 2a4.243 4.243 0 0 1-6 0l-5-5a4.243 4.243 0 0 1 0-6l5-5a4.243 4.243 0 0 1 6 0l5 5a4.243 4.243 0 0 1 0 6z"/>
  </g>,
)

export const Download = /* @__PURE__ */ createUiIcon(
  'download',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 16a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4"/>
    <path d="m8 12l4 4l4-4m-4 4V4"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 12l4 4l4-4m-4 4V4M4 16a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4"/>,
)

export const ExternalLink = /* @__PURE__ */ createUiIcon(
  'external-link',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M15 4h5v5m0-5l-7 7"/>
    <path d="M10 5H9a4 4 0 0 0-4 4v6a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4v-1"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M19 5v10a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M10 5H9a4 4 0 0 0-4 4v6a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4v-1M15 4h5v5m0-5l-7 7"/>
  </g>,
)

export const Eye = /* @__PURE__ */ createUiIcon(
  'eye',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/>
    <path d="M3 12a9.75 9.75 0 0 1 18 0a9.75 9.75 0 0 1-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M21 12a9.75 9.75 0 0 1-18 0a9.75 9.75 0 0 1 18 0m-9 2a2 2 0 1 0 .001-3.999A2 2 0 0 0 12 14"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9.75 9.75 0 0 1 18 0a9.75 9.75 0 0 1-18 0m7 0a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/>
  </g>,
)

export const EyeOff = /* @__PURE__ */ createUiIcon(
  'eye-off',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10.586 10.586a2 2 0 1 0 2.828 2.828M2 2l20 20"/>
    <path d="M16.76 16.76A9.75 9.75 0 0 1 3 12a9.74 9.74 0 0 1 4.24-4.76M12 6a9.75 9.75 0 0 1 9 6a9.8 9.8 0 0 1-1.073 1.927"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 6a9.75 9.75 0 0 1 9 6a9.8 9.8 0 0 1-1.073 1.927Zm-9 6a9.74 9.74 0 0 1 4.241-4.759l9.518 9.518A9.75 9.75 0 0 1 3 12"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M16.76 16.76A9.75 9.75 0 0 1 3 12a9.74 9.74 0 0 1 4.24-4.76M12 6a9.75 9.75 0 0 1 9 6a9.8 9.8 0 0 1-1.073 1.927m-9.341-3.341a2 2 0 1 0 2.828 2.828M2 2l20 20"/>
  </g>,
)

export const FileCode = /* @__PURE__ */ createUiIcon(
  'file-code',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m14 13l2 2l-2 2m-4 0l-2-2l2-2"/>
    <path d="M13 3H9a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9m-6-6l6 6m-6-6v4a2 2 0 0 0 2 2h4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m13 3l.034.034q-.01-.01-.022-.004a.02.02 0 0 0-.012.018V7a2 2 0 0 0 2 2h3.952a.02.02 0 0 0 .018-.012q.006-.012-.004-.022L19 9v8a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M13 3H9a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9m-6-6l6 6m-6-6v4a2 2 0 0 0 2 2h4m-5 4l2 2l-2 2m-4 0l-2-2l2-2"/>
  </g>,
)

export const FileDiff = /* @__PURE__ */ createUiIcon(
  'git-compare',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M19 16v-6a4 4 0 0 0-4-4h-4m3-3l-3 3l3 3M5 8v6a4 4 0 0 0 4 4h4m-3-3l3 3l-3 3"/>
    <path d="M3 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m14 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 6a2 2 0 1 1 3.999-.001A2 2 0 0 1 3 6m14 12a2 2 0 1 1 3.999-.001A2 2 0 0 1 17 18"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m14 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0m2-2v-6a4 4 0 0 0-4-4h-4m3-3l-3 3l3 3M5 8v6a4 4 0 0 0 4 4h4m-3-3l3 3l-3 3"/>
  </g>,
)
export { FileDiff as GitCompareArrows }

export const FileText = /* @__PURE__ */ createUiIcon(
  'file-text',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 13h6m-6 4h6"/>
    <path d="M13 3H9a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9m-6-6l6 6m-6-6v4a2 2 0 0 0 2 2h4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m13 3l.034.034q-.01-.01-.022-.004a.02.02 0 0 0-.012.018V7a2 2 0 0 0 2 2h3.952a.02.02 0 0 0 .018-.012q.006-.012-.004-.022L19 9v8a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M13 3H9a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9m-6-6l6 6m-6-6v4a2 2 0 0 0 2 2h4M9 13h6m-6 4h6"/>
  </g>,
)

export const Files = /* @__PURE__ */ createUiIcon(
  'files',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M11 3h5m0 0l5 5m-5-5v4a1 1 0 0 0 1 1h4m0 0v6a4 4 0 0 1-4 4"/>
    <path d="M8 6H7a4 4 0 0 0-4 4v7a4 4 0 0 0 4 4h2a4 4 0 0 0 4-4v-6M8 6l5 5M8 6v4a1 1 0 0 0 1 1h4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m8 6l.034.034q-.01-.01-.022-.004A.02.02 0 0 0 8 6.048V10a1 1 0 0 0 1 1h3.952a.02.02 0 0 0 .018-.012q.005-.013-.004-.022L13 11v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-7a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 6H7a4 4 0 0 0-4 4v7a4 4 0 0 0 4 4h2a4 4 0 0 0 4-4v-6M8 6l5 5M8 6v4a1 1 0 0 0 1 1h4m-2-8h5m0 0l5 5m-5-5v4a1 1 0 0 0 1 1h4m0 0v6a4 4 0 0 1-4 4"/>
  </g>,
)

export const Filter = /* @__PURE__ */ createUiIcon(
  'filter',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 4h7a1 1 0 0 1 1 1c0 .64-.36 1.36-1 2l-4 4c-.64.64-1 1.36-1 2v4c0 .613-.774 1.387-2 2c-.919.46-2-.081-2-1v-5c0-.64-.36-1.36-1-2L5 7c-.64-.64-1-1.36-1-2a1 1 0 0 1 1-1z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M19 4a1 1 0 0 1 1 1c0 .763-.48 1.479-1 2l-4 4c-.52.521-1 1.237-1 2v4c-.001.85-1.349 1.674-2 2c-.919.459-2-.081-2-1v-5c0-.763-.48-1.479-1-2L5 7c-.52-.521-1-1.237-1-2a1 1 0 0 1 1-1Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 4h7a1 1 0 0 1 1 1c0 .64-.36 1.36-1 2l-4 4c-.64.64-1 1.36-1 2v4c0 .613-.774 1.387-2 2c-.919.46-2-.081-2-1v-5c0-.64-.36-1.36-1-2L5 7c-.64-.64-1-1.36-1-2a1 1 0 0 1 1-1z"/>
  </g>,
)

export const Flag = /* @__PURE__ */ createUiIcon(
  'flag',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 15v6"/>
    <path d="M4 15c6-3 10 3 16 0V4C14 7 10 1 4 4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 15V4c3-1.5 5.5-.75 8 0s5 1.5 8 0v11c-3 1.5-5.5.75-8 0s-5-1.5-8 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 15c6-3 10 3 16 0V4C14 7 10 1 4 4Zm0 0v6"/>
  </g>,
)
export { Flag as FlagOff }

export const Focus = /* @__PURE__ */ createUiIcon(
  'scan',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 12h10"/>
    <path d="M3 7a4 4 0 0 1 4-4m10 0a4 4 0 0 1 4 4m0 10a4 4 0 0 1-4 4M7 21a4 4 0 0 1-4-4"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4m10 0a4 4 0 0 1 4 4m0 10a4 4 0 0 1-4 4M7 21a4 4 0 0 1-4-4m4-5h10"/>,
)

export const Folder = /* @__PURE__ */ createUiIcon(
  'folder',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 6h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2h5z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m10 4l2 2h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 6h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2h5z"/>
  </g>,
)

export const FolderKanban = /* @__PURE__ */ createUiIcon(
  'folders',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 5a2 2 0 0 1 2-2h3l2 2m0 0h3a4 4 0 0 1 4 4v6"/>
    <path d="M10 11h3a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-6a2 2 0 0 1 2-2h3z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m8 9l2 2h3a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-6a2 2 0 0 1 2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M10 11h3a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-6a2 2 0 0 1 2-2h3zM7 5a2 2 0 0 1 2-2h3l2 2m0 0h3a4 4 0 0 1 4 4v6"/>
  </g>,
)

export const FolderOpen = /* @__PURE__ */ createUiIcon(
  'folder-open',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M19 11v-1a4 4 0 0 0-4-4h-3l-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2"/>
    <path d="m5 20l2-6c.597-1.792 2.208-3 4-3h8c.984 0 1.492 1.524 1 3l-1 3c-.597 1.792-2.208 3-4 3z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m10 4l2 2h3a4 4 0 0 1 4 4v1c.984 0 1.492 1.524 1 3l-1 3c-.577 1.728-2.149 2.999-4 3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m5 20l2-6c.597-1.792 2.208-3 4-3h8c.984 0 1.492 1.524 1 3l-1 3c-.597 1.792-2.208 3-4 3zm14-9v-1a4 4 0 0 0-4-4h-3l-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2"/>
  </g>,
)

export const FolderPlus = /* @__PURE__ */ createUiIcon(
  'folder-plus',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 13h6m-3-3v6"/>
    <path d="M12 6h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2h5z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m10 4l2 2h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 6h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2h5zm-3 7h6m-3-3v6"/>
  </g>,
)

export const FolderSearch = /* @__PURE__ */ createUiIcon(
  'folder-search',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0m4 2l2 2"/>
    <path d="M12 6h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2h5z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m10 4l2 2h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 6h5a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2h5zm-3 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m4 2l2 2"/>
  </g>,
)

export const FolderTree = /* @__PURE__ */ createUiIcon(
  'list-tree',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 6v8a4 4 0 0 0 4 4m-4-6h4"/>
    <path d="M8 6h12m-8 6h8m-8 6h8"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 6h12m-8 6h8m-8 6h8M4 6v8a4 4 0 0 0 4 4m-4-6h4"/>,
)

export const GanttChartSquare = /* @__PURE__ */ createUiIcon(
  'chart-gantt',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 4v12a4 4 0 0 0 4 4h14"/>
    <path d="M7 8h6m-3 4h7m-3 4h6"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7 8h6m-3 4h7m-3 4h6M3 4v12a4 4 0 0 0 4 4h14"/>,
)

export const GitBranch = /* @__PURE__ */ createUiIcon(
  'git-branch',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M5 16a4 4 0 0 1 4-4h6a4 4 0 0 0 4-4"/>
    <path d="M3 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m0 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0M17 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0M5 8v8"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 6a2 2 0 1 1 3.999-.001A2 2 0 0 1 3 6m14 0a2 2 0 1 1 3.999-.001A2 2 0 0 1 17 6M3 18a2 2 0 1 1 3.999-.001A2 2 0 0 1 3 18"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m0 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0M17 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0M5 8v8m0 0a4 4 0 0 1 4-4h6a4 4 0 0 0 4-4"/>
  </g>,
)

export const Globe = /* @__PURE__ */ createUiIcon(
  'globe',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-9c-2.21 0-4 4.03-4 9s1.79 9 4 9m0-18c2.21 0 4 4.03 4 9s-1.79 9-4 9m-9-9h18"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 21a9 9 0 0 1-9-9a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-9c-2.21 0-4 4.03-4 9s1.79 9 4 9m0-18c2.21 0 4 4.03 4 9s-1.79 9-4 9m-9-9h18"/>
  </g>,
)
export { Globe as Globe2 }

export const GripHorizontal = /* @__PURE__ */ createUiIcon(
  'drag-horizontal',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0M5 15a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M6 10a1 1 0 1 1 0-2a1 1 0 0 1 0 2m6 0a1 1 0 1 1 0-2a1 1 0 0 1 0 2m6 0a1 1 0 1 1 0-2a1 1 0 0 1 0 2M6 16a1 1 0 1 1 0-2a1 1 0 0 1 0 2m6 0a1 1 0 1 1 0-2a1 1 0 0 1 0 2m6 0a1 1 0 1 1 0-2a1 1 0 0 1 0 2"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0M5 15a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
)

export const Group = /* @__PURE__ */ createUiIcon(
  'group',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 6a3 3 0 0 1 3-3m12 0a3 3 0 0 1 3 3m0 12a3 3 0 0 1-3 3M6 21a3 3 0 0 1-3-3"/>
    <path d="M14 12H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2zm-4 0h5a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M15 12a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M14 12H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2zm-4 0h5a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2zM3 6a3 3 0 0 1 3-3m12 0a3 3 0 0 1 3 3m0 12a3 3 0 0 1-3 3M6 21a3 3 0 0 1-3-3"/>
  </g>,
)

export const Hash = /* @__PURE__ */ createUiIcon(
  'hash',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9h14M5 15h14M10 4L8 20m8-16l-2 16"/>,
)

export const HelpCircle = /* @__PURE__ */ createUiIcon(
  'circle-help',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 11a3 3 0 1 1 3 3m0 3h.01"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m6-1a3 3 0 1 1 3 3m0 3h.01"/>
  </g>,
)

export const Image = /* @__PURE__ */ createUiIcon(
  'image',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m3 17l4-4a2.83 2.83 0 0 1 4 0l2 2a1.414 1.414 0 0 0 2 0l1-1a1.414 1.414 0 0 1 2 0l3 3m-7-9a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
    <path d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M17 3a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm0 10l4-4a2.83 2.83 0 0 1 4 0l2 2a1.414 1.414 0 0 0 2 0l1-1a1.414 1.414 0 0 1 2 0l3 3m-7-9a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
)

export const Inbox = /* @__PURE__ */ createUiIcon(
  'inbox',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 13h2c1.28 0 2.36.36 3 1l1 1c.64.64 1.72 1 3 1s2.36-.36 3-1l1-1c.64-.64 1.72-1 3-1h2"/>
    <path d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 13h2c1.041 0 2.236.237 3 1l1 1c.764.763 1.959 1 3 1s2.236-.237 3-1l1-1c.764-.763 1.959-1 3-1h2v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm0 5h2c1.28 0 2.36.36 3 1l1 1c.64.64 1.72 1 3 1s2.36-.36 3-1l1-1c.64-.64 1.72-1 3-1h2"/>
  </g>,
)

export const Info = /* @__PURE__ */ createUiIcon(
  'circle-info',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 8h.01M12 11v5"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-4h.01M12 11v5"/>
  </g>,
)

export const Italic = /* @__PURE__ */ createUiIcon(
  'italic',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 19h4m-2 0l4-14m-2 0h4"/>,
)

export const Key = /* @__PURE__ */ createUiIcon(
  'key',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m16 8l2 2m1-5l2 2"/>
    <path d="m12 12l9-9M3 16a5 5 0 1 0 10 0a5 5 0 0 0-10 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M8 21a5 5 0 1 1 .001-10.001A5 5 0 0 1 8 21"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m12 12l9-9M3 16a5 5 0 1 0 10 0a5 5 0 0 0-10 0m13-8l2 2m1-5l2 2"/>
  </g>,
)
export { Key as KeyRound }

export const Keyboard = /* @__PURE__ */ createUiIcon(
  'keyboard',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 15h8"/>
    <path d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm3 0h.01M9 9h.01M12 9h.01M15 9h.01M18 9h.01M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm3 0h.01M9 9h.01M12 9h.01M15 9h.01M18 9h.01M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01M8 15h8"/>
  </g>,
)

export const Laptop = /* @__PURE__ */ createUiIcon(
  'laptop',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 18a2 2 0 0 1 2-2h14a2 2 0 1 1 0 4H5a2 2 0 0 1-2-2"/>
    <path d="M5 16V8a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v8"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 16V8a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v8Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 16V8a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v8M3 18a2 2 0 0 1 2-2h14a2 2 0 1 1 0 4H5a2 2 0 0 1-2-2"/>
  </g>,
)

export const Layers = /* @__PURE__ */ createUiIcon(
  'layers',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m4 12l8 4l8-4M4 16l8 4l8-4"/>
    <path d="m8 6l4-2l6 3a1.118 1.118 0 0 1 0 2l-6 3l-6-3a1.118 1.118 0 0 1 0-2z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m12 4l6 3a1.118 1.118 0 0 1 0 2l-6 3l-6-3a1.118 1.118 0 0 1 0-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 6l4-2l6 3a1.118 1.118 0 0 1 0 2l-6 3l-6-3a1.118 1.118 0 0 1 0-2zm-4 6l8 4l8-4M4 16l8 4l8-4"/>
  </g>,
)

export const Link2 = /* @__PURE__ */ createUiIcon(
  'link-horizontal',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 12h8"/>
    <path d="M9 8H7a4 4 0 1 0 0 8h2m6-8h2a4 4 0 1 1 0 8h-2"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 8H7a4 4 0 1 0 0 8h2m6-8h2a4 4 0 1 1 0 8h-2m-7-4h8"/>,
)

export const Link2Off = /* @__PURE__ */ createUiIcon(
  'link-horizontal-off',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 12h4M2 2l20 20"/>
    <path d="M8 8H7a4 4 0 1 0 0 8h2m6-8h2a4 4 0 0 1 3.284 6.284"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 8H7a4 4 0 1 0 0 8h2m6-8h2a4 4 0 0 1 3.284 6.284M8 12h4M2 2l20 20"/>,
)

export const List = /* @__PURE__ */ createUiIcon(
  'list-unordered',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M5 7h.01M5 12h.01M5 17h.01"/>
    <path d="M9 7h10M9 12h10M9 17h10"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 7h10M9 12h10M9 17h10M5 7h.01M5 12h.01M5 17h.01"/>,
)

export const ListFilter = /* @__PURE__ */ createUiIcon(
  'list-filter',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 12h10m-7 6h4"/>
    <path d="M4 6h16"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M7 12h10m-7 6h4"/>,
)

export const ListTodo = /* @__PURE__ */ createUiIcon(
  'list-todo',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 11l2 2l4-4"/>
    <path d="M13 7h8m-8 10h8"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m-8 10h8M3 6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 11l2 2l4-4"/>
  </g>,
)

export const Loader2 = /* @__PURE__ */ createUiIcon(
  'spinner',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 12a9 9 0 0 1 9-9"/>
    <path d="M21 12a9 9 0 0 1-18 0"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 0 1-18 0m0 0a9 9 0 0 1 9-9"/>,
)
export { Loader2 as LoaderCircle }

export const LocateFixed = /* @__PURE__ */ createUiIcon(
  'locate',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 12a3 3 0 0 1 6 0m0 0a3 3 0 0 1-6 0"/>
    <path d="M5 12a7 7 0 1 0 14 0a7 7 0 0 0-14 0m7-9v2m0 14v2m-9-9h2m14 0h2"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 12a7 7 0 1 1 14 0a7 7 0 0 1-14 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 12a7 7 0 1 0 14 0a7 7 0 0 0-14 0m7-9v2m0 14v2m-9-9h2m14 0h2M9 12a3 3 0 0 1 6 0m0 0a3 3 0 0 1-6 0"/>
  </g>,
)

export const Lock = /* @__PURE__ */ createUiIcon(
  'lock',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 9V7a4 4 0 1 1 8 0v2"/>
    <path d="M4 13a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm7 2a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M8 9h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 13a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm7 2a1 1 0 1 0 2 0a1 1 0 0 0-2 0M8 9V7a4 4 0 1 1 8 0v2"/>
  </g>,
)

export const LockOpen = /* @__PURE__ */ createUiIcon(
  'lock-open',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 9V7a4 4 0 0 1 7.464-2"/>
    <path d="M4 13a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm7 2a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M8 9h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 13a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm7 2a1 1 0 1 0 2 0a1 1 0 0 0-2 0M8 9V7a4 4 0 0 1 7.464-2"/>
  </g>,
)

export const LogOut = /* @__PURE__ */ createUiIcon(
  'log-out',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m18 15l3-3m0 0l-3-3m3 3H11"/>
    <path d="M14 17a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 7a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M14 17a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4m4 8l3-3m0 0l-3-3m3 3H11"/>
  </g>,
)

export const MailOpen = /* @__PURE__ */ createUiIcon(
  'mail-open',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m4 10l4 4c.64.64 1.72 1 3 1h2c1.28 0 2.36-.36 3-1l4-4"/>
    <path d="M12 21H7a4 4 0 0 1-4-4v-6c0-1.25 1.126-2.75 3-4l3-2a5.41 5.41 0 0 1 6 0l3 2c1.874 1.25 3 2.75 3 4v6a4 4 0 0 1-4 4z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M7 21a4 4 0 0 1-4-4v-6c0-1.249 1.126-2.751 3-4l3-2a5.41 5.41 0 0 1 6 0l3 2c1.874 1.249 3 2.751 3 4v6a4 4 0 0 1-4 4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 21H7a4 4 0 0 1-4-4v-6c0-1.25 1.126-2.75 3-4l3-2a5.41 5.41 0 0 1 6 0l3 2c1.874 1.25 3 2.75 3 4v6a4 4 0 0 1-4 4zM4 10l4 4c.64.64 1.72 1 3 1h2c1.28 0 2.36-.36 3-1l4-4"/>
  </g>,
)

export const MapPin = /* @__PURE__ */ createUiIcon(
  'map-pin',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10 9a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/>
    <path d="M12 21c-3-2-7-6-7-11a7 7 0 0 1 14 0c0 5-4 9-7 11"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 21c-3-2-7-6-7-11a7 7 0 1 1 14 0c0 5-4 9-7 11"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 21c-3-2-7-6-7-11a7 7 0 0 1 14 0c0 5-4 9-7 11M10 9a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/>
  </g>,
)

export const Maximize2 = /* @__PURE__ */ createUiIcon(
  'expand',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M14 4h6v6M10 20H4v-6"/>,
)

export const MessageCircleDashed = /* @__PURE__ */ createUiIcon(
  'chat-circle',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 16a8.944 8.944 0 1 1 4 4l-5 1Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 16A8.944 8.944 0 0 1 18.325 5.675A8.944 8.944 0 0 1 8 20l-5 1Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 16a8.944 8.944 0 1 1 4 4l-5 1Z"/>
  </g>,
)

export const MessageCircleQuestion = /* @__PURE__ */ createUiIcon(
  'chat-circle-help',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10 11a2 2 0 1 1 2 2m0 3h.01"/>
    <path d="M4 16a8.944 8.944 0 1 1 4 4l-5 1Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 16A8.944 8.944 0 0 1 18.325 5.675A8.944 8.944 0 0 1 8 20l-5 1Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 16a8.944 8.944 0 1 1 4 4l-5 1Zm6-5a2 2 0 1 1 2 2m0 3h.01"/>
  </g>,
)

export const MessageSquare = /* @__PURE__ */ createUiIcon(
  'chat',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 17H9c-1.28 0-2.36.36-3 1l-1 1c-.738.738-2-.524-2-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M17 17H9c-1.041 0-2.236.237-3 1l-1 1c-.738.738-2-.524-2-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 17H9c-1.28 0-2.36.36-3 1l-1 1c-.738.738-2-.524-2-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4z"/>
  </g>,
)

export const MessageSquareMore = /* @__PURE__ */ createUiIcon(
  'chat-dots',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 10h.01M12 10h.01M16 10h.01"/>
    <path d="M12 17H9c-1.28 0-2.36.36-3 1l-1 1c-.738.738-2-.524-2-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M17 17H9c-1.041 0-2.236.237-3 1l-1 1c-.738.738-2-.524-2-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 17H9c-1.28 0-2.36.36-3 1l-1 1c-.738.738-2-.524-2-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4zm-4-7h.01M12 10h.01M16 10h.01"/>
  </g>,
)

export const MessagesSquare = /* @__PURE__ */ createUiIcon(
  'chat-conversation',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M19 9a2 2 0 0 1 2 2v6c0 1.476-1.262 2.738-2 2l-1-1c-.64-.64-1.72-1-3-1H9"/>
    <path d="M3 10V7a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H9c-1.28 0-2.36.36-3 1l-1 1c-.738.738-2-.524-2-2z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 13V7a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H9c-1.041 0-2.236.237-3 1l-1 1c-.738.738-2-.524-2-2"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 10V7a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H9c-1.28 0-2.36.36-3 1l-1 1c-.738.738-2-.524-2-2zm16-1a2 2 0 0 1 2 2v6c0 1.476-1.262 2.738-2 2l-1-1c-.64-.64-1.72-1-3-1H9"/>
  </g>,
)

export const Minimize2 = /* @__PURE__ */ createUiIcon(
  'shrink',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M20 10h-6V4M4 14h6v6"/>,
)

export const Minus = /* @__PURE__ */ createUiIcon(
  'minus',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 12h12"/>,
)

export const Monitor = /* @__PURE__ */ createUiIcon(
  'monitor',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 20h6"/>
    <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm5 12h6"/>
  </g>,
)

export const Moon = /* @__PURE__ */ createUiIcon(
  'moon',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-9-9a6.403 6.403 0 1 0 9 9"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 3a6.403 6.403 0 1 0 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9a9 9 0 0 1 9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-9-9a6.403 6.403 0 1 0 9 9"/>
  </g>,
)

export const MoreHorizontal = /* @__PURE__ */ createUiIcon(
  'more-horizontal',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 12a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M6 13a1 1 0 1 1 0-2a1 1 0 0 1 0 2m6 0a1 1 0 1 1 0-2a1 1 0 0 1 0 2m6 0a1 1 0 1 1 0-2a1 1 0 0 1 0 2"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 12a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0m6 0a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
)

export const Network = /* @__PURE__ */ createUiIcon(
  'network',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 8v4m-6 4a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4"/>
    <path d="M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2ZM3 18a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm12 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2ZM3 18a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm12 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2ZM3 18a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm12 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2ZM12 8v4m-6 4a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4"/>
  </g>,
)

export const Package = /* @__PURE__ */ createUiIcon(
  'package',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m4 8l1-2c.613-1.226 1.774-2 3-2h8c1.226 0 2.387.774 3 2l1 2M4 8h16"/>
    <path d="M4 8v8a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4V8"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 6c.569-1.137 1.695-1.999 3-2h8c1.305.001 2.431.863 3 2l1 2H4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 8v8a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4V8M4 8l1-2c.613-1.226 1.774-2 3-2h8c1.226 0 2.387.774 3 2l1 2M4 8h16"/>
  </g>,
)

export const PackageOpen = /* @__PURE__ */ createUiIcon(
  'box-export',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m18 21l3-3l-3-3m3 3h-6"/>
    <path d="M21 12V7.687a2 2 0 0 0-1.114-1.793L16.5 4.222m0 0l-3.614-1.785a2 2 0 0 0-1.772 0l-7 3.457A2 2 0 0 0 3 7.687v8.626a2 2 0 0 0 1.114 1.793l6.093 3.008A1.243 1.243 0 0 0 12 20v-9.111M3.32 6.602L12 10.89l8.68-4.287"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 10.889V20a1.243 1.243 0 0 1-1.793 1.114l-6.093-3.008A2 2 0 0 1 3 16.313V7.687a2 2 0 0 1 1.114-1.793l7-3.457a2 2 0 0 1 1.772 0l6.321 3.122a.987.987 0 0 1 0 1.771Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 12V7.687a2 2 0 0 0-1.114-1.793L16.5 4.222m0 0l-3.614-1.785a2 2 0 0 0-1.772 0l-7 3.457A2 2 0 0 0 3 7.687v8.626a2 2 0 0 0 1.114 1.793l6.093 3.008A1.243 1.243 0 0 0 12 20v-9.111M3.32 6.602L12 10.89l8.68-4.287M18 21l3-3l-3-3m3 3h-6"/>
  </g>,
)

export const Palette = /* @__PURE__ */ createUiIcon(
  'palette',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 12h.01M9 8h.01M14 7h.01M17 11h.01"/>
    <path d="M12 21a9 9 0 1 1 9-9a4 4 0 0 1-4 4h-2a2 2 0 0 0-2 2v2a1 1 0 0 1-1 1"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M17 16h-2a2 2 0 0 0-2 2v2a1 1 0 0 1-1 1a9 9 0 0 1-9-9a9 9 0 0 1 9-9a9 9 0 0 1 9 9a4 4 0 0 1-4 4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 1 1 9-9a4 4 0 0 1-4 4h-2a2 2 0 0 0-2 2v2a1 1 0 0 1-1 1m-5-9h.01M9 8h.01M14 7h.01M17 11h.01"/>
  </g>,
)

export const PanelLeft = /* @__PURE__ */ createUiIcon(
  'panel-left',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 4v16"/>
    <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 20H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4h1Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm5-4v16"/>
  </g>,
)

export const PanelRight = /* @__PURE__ */ createUiIcon(
  'panel-right',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M15 4v16"/>
    <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M16 4a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-1V4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm11-4v16"/>
  </g>,
)

export const PanelRightOpen = /* @__PURE__ */ createUiIcon(
  'panel-right-open',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m11 9l-3 3l3 3"/>
    <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm11-4v16"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M16 4a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-1V4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm11-4v16M11 9l-3 3l3 3"/>
  </g>,
)

export const PanelsTopLeft = /* @__PURE__ */ createUiIcon(
  'panel-top',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 9h16"/>
    <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 9V8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v1Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm0 1h16"/>
  </g>,
)

export const Paperclip = /* @__PURE__ */ createUiIcon(
  'paperclip',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m4 10l5-5a6.364 6.364 0 0 1 9 9l-5 5a4.243 4.243 0 0 1-6-6l5-5a2.121 2.121 0 1 1 3 3l-4 4"/>,
)

export const PauseCircle = /* @__PURE__ */ createUiIcon(
  'circle-pause',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M10 9v6m4-6v6"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m7-3v6m4-6v6"/>
  </g>,
)

export const Pencil = /* @__PURE__ */ createUiIcon(
  'pencil',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 20H4v-4"/>
    <path d="M4 16L14 6a2.828 2.828 0 1 1 4 4L8 20m4-12l4 4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4 16L14 6a2.828 2.828 0 1 1 4 4L8 20H4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 16L14 6a2.828 2.828 0 1 1 4 4L8 20m4-12l4 4m-8 8H4v-4"/>
  </g>,
)

export const Pin = /* @__PURE__ */ createUiIcon(
  'pin',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 17v4"/>
    <path d="M12 3h4a2 2 0 1 1 0 4a1 1 0 0 0-1 1v3c0 2 4 2 4 4v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1c0-2 4-2 4-4V8a1 1 0 0 0-1-1a2 2 0 1 1 0-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M8 3h8a2 2 0 1 1 0 4a1 1 0 0 0-1 1v3c.004 2.018 3.996 1.982 4 4v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1c.004-2.018 3.996-1.982 4-4V8a1 1 0 0 0-1-1a2 2 0 1 1 0-4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 3h4a2 2 0 1 1 0 4a1 1 0 0 0-1 1v3c0 2 4 2 4 4v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1c0-2 4-2 4-4V8a1 1 0 0 0-1-1a2 2 0 1 1 0-4Zm0 14v4"/>
  </g>,
)

export const PinOff = /* @__PURE__ */ createUiIcon(
  'pin-off',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 17v4M4 2l18 18"/>
    <path d="M11 3h5a2 2 0 1 1 0 4a1 1 0 0 0-.707.293m3.414 9.414A1 1 0 0 1 18 17H6a1 1 0 0 1-1-1v-1c0-2 4-2 4-4V8a1 1 0 0 0-1-1a2 2 0 0 1-1.823-2.823"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M11 3h5a2 2 0 1 1 0 4a1 1 0 0 0-.707.293Zm7 14H6a1 1 0 0 1-1-1v-1c.008-2.035 3.992-1.965 4-4V8a1 1 0 0 0-1-1a2.002 2.002 0 0 1-1.823-2.823l12.53 12.53A1 1 0 0 1 18 17"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M11 3h5a2 2 0 1 1 0 4a1 1 0 0 0-.707.293m3.414 9.414A1 1 0 0 1 18 17H6a1 1 0 0 1-1-1v-1c0-2 4-2 4-4V8a1 1 0 0 0-1-1a2 2 0 0 1-1.823-2.823M12 17v4M4 2l18 18"/>
  </g>,
)

export const Play = /* @__PURE__ */ createUiIcon(
  'play',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m10.59 4.456l8 5c1.88 1.175 1.88 3.913 0 5.088l-8 5C8.592 20.793 6 19.356 6 17V7c0-2.356 2.592-3.793 4.59-2.544"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m10.59 4.456l8 5a3 3 0 0 1 0 5.088l-8 5A2.999 2.999 0 0 1 6 17V7a3 3 0 0 1 4.59-2.544"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m10.59 4.456l8 5c1.88 1.175 1.88 3.913 0 5.088l-8 5C8.592 20.793 6 19.356 6 17V7c0-2.356 2.592-3.793 4.59-2.544"/>
  </g>,
)

export const Plus = /* @__PURE__ */ createUiIcon(
  'plus',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 12h12m-6-6v12"/>,
)

export const Power = /* @__PURE__ */ createUiIcon(
  'power',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 3v8"/>
    <path d="M17 7a7.81 7.81 0 0 1 1 11c-3.123 3.747-8.877 3.747-12 0A7.81 7.81 0 0 1 7 7"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4.19 13a7.81 7.81 0 1 1 15.622 0A7.81 7.81 0 1 1 4.19 13"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M17 7a7.81 7.81 0 0 1 1 11c-3.123 3.747-8.877 3.747-12 0A7.81 7.81 0 0 1 7 7m5-4v8"/>
  </g>,
)

export const PowerOff = /* @__PURE__ */ createUiIcon(
  'plug-off',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 3v4m6-4v4M2 20L20 2"/>
    <path d="M6 16v-5a4 4 0 0 1 4-4h5m3 3v3a4 4 0 0 1-4 4h-3m1 0v4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M6.716 15.284A3.97 3.97 0 0 1 6 13v-2a4 4 0 0 1 4-4h4q.455 0 .899.101Zm11.183-5.183q.1.444.101.899v2a4 4 0 0 1-4 4h-3Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 16v-5a4 4 0 0 1 4-4h5m3 3v3a4 4 0 0 1-4 4h-3m1 0v4M9 3v4m6-4v4M2 20L20 2"/>
  </g>,
)

export const Radio = /* @__PURE__ */ createUiIcon(
  'broadcast',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M15 9a4.243 4.243 0 0 1 0 6m3-9a8.485 8.485 0 0 1 0 12m-9-3a4.243 4.243 0 0 1 0-6m-3 9A8.485 8.485 0 0 1 6 6"/>
    <path d="M12 12h.01"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 12h.01M15 9a4.243 4.243 0 0 1 0 6m3-9a8.485 8.485 0 0 1 0 12m-9-3a4.243 4.243 0 0 1 0-6m-3 9A8.485 8.485 0 0 1 6 6"/>,
)

export const Redo2 = /* @__PURE__ */ createUiIcon(
  'redo',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19 15a7.616 7.616 0 1 1 0-6m-6 0h6V3"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4.384 12a7.617 7.617 0 1 1 15.233 0a7.617 7.617 0 1 1-15.233 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19 15a7.616 7.616 0 1 1 0-6m-6 0h6V3"/>
  </g>,
)

export const RefreshCcw = /* @__PURE__ */ createUiIcon(
  'reload',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19 9A7.616 7.616 0 0 0 5 9m6 0H5V3m0 12a7.616 7.616 0 0 0 14 0m-6 0h6v6"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4.384 12a7.617 7.617 0 1 1 15.233 0a7.617 7.617 0 1 1-15.233 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19 9A7.616 7.616 0 0 0 5 9m6 0H5V3m0 12a7.616 7.616 0 0 0 14 0m-6 0h6v6"/>
  </g>,
)

export const RefreshCw = /* @__PURE__ */ createUiIcon(
  'reload-alt',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9a7.616 7.616 0 0 1 14 0m-6 0h6V3m0 12a7.616 7.616 0 0 1-14 0m6 0H5v6"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4.384 12a7.617 7.617 0 1 1 15.233 0a7.617 7.617 0 1 1-15.233 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9a7.616 7.616 0 0 1 14 0m-6 0h6V3m0 12a7.616 7.616 0 0 1-14 0m6 0H5v6"/>
  </g>,
)

export const RotateCcw = /* @__PURE__ */ createUiIcon(
  'rotate-left',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 6h3a4 4 0 0 1 4 4m-4-7l-3 3l3 3"/>
    <path d="M19 14v2a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9a3 3 0 0 1 3-3"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 10a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19 14v2a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9a3 3 0 0 1 3-3m4 0h3a4 4 0 0 1 4 4m-4-7l-3 3l3 3"/>
  </g>,
)

export const RotateCw = /* @__PURE__ */ createUiIcon(
  'rotate-right',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 6H9a4 4 0 0 0-4 4m4-7l3 3l-3 3"/>
    <path d="M5 14v2a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9a3 3 0 0 0-3-3"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M19 10v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 14v2a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9a3 3 0 0 0-3-3m-4 0H9a4 4 0 0 0-4 4m4-7l3 3l-3 3"/>
  </g>,
)

export const Rows = /* @__PURE__ */ createUiIcon(
  'rows',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 0 6H7a3 3 0 0 1-3-3m0 10a3 3 0 0 1 3-3h10a3 3 0 0 1 0 6H7a3 3 0 0 1-3-3"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M7 4h10a3 3 0 1 1 0 6H7a3 3 0 1 1 0-6m0 10h10a3 3 0 1 1 0 6H7a3 3 0 1 1 0-6"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 0 6H7a3 3 0 0 1-3-3m0 10a3 3 0 0 1 3-3h10a3 3 0 0 1 0 6H7a3 3 0 0 1-3-3"/>
  </g>,
)

export const Scissors = /* @__PURE__ */ createUiIcon(
  'scissors',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 6a3 3 0 1 0 6 0a3 3 0 0 0-6 0m0 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
    <path d="M8.121 15.879L21 3M8.121 8.121L12 12m3 3l6 6"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M6 9a3 3 0 1 1 0-6a3 3 0 0 1 0 6m0 12a3 3 0 1 1 0-6a3 3 0 0 1 0 6"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8.121 15.879L21 3M8.121 8.121L12 12m3 3l6 6M3 6a3 3 0 1 0 6 0a3 3 0 0 0-6 0m0 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
  </g>,
)

export const Search = /* @__PURE__ */ createUiIcon(
  'search',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m15 15l6 6"/>
    <path d="M3 10a7 7 0 1 0 14 0a7 7 0 0 0-14 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 10a7 7 0 1 1 14 0a7 7 0 0 1-14 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 10a7 7 0 1 0 14 0a7 7 0 0 0-14 0m12 5l6 6"/>
  </g>,
)

export const Send = /* @__PURE__ */ createUiIcon(
  'paper-plane',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m11 13l3-3"/>
    <path d="M12 6L6 8c-1.107.369-.476 2.262 1 3l2 1a6.7 6.7 0 0 1 3 3l1 2c.738 1.476 2.631 2.107 3 1l4-12c.412-1.236-.764-2.412-2-2z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M18 4a1.58 1.58 0 0 1 2 2l-4 12c-.369 1.107-2.262.476-3-1l-1-2a6.7 6.7 0 0 0-3-3l-2-1c-1.476-.738-2.107-2.631-1-3Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 6L6 8c-1.107.369-.476 2.262 1 3l2 1a6.7 6.7 0 0 1 3 3l1 2c.738 1.476 2.631 2.107 3 1l4-12c.412-1.236-.764-2.412-2-2zm-1 7l3-3"/>
  </g>,
)

export const Server = /* @__PURE__ */ createUiIcon(
  'server',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 7h.01M7 17h.01"/>
    <path d="M3 7a3 3 0 0 1 3-3h12a3 3 0 0 1 0 6H6a3 3 0 0 1-3-3m0 10a3 3 0 0 1 3-3h12a3 3 0 0 1 0 6H6a3 3 0 0 1-3-3"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M6 4h12a3 3 0 1 1 0 6H6a3 3 0 1 1 0-6m0 10h12a3 3 0 1 1 0 6H6a3 3 0 1 1 0-6"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a3 3 0 0 1 3-3h12a3 3 0 0 1 0 6H6a3 3 0 0 1-3-3m0 10a3 3 0 0 1 3-3h12a3 3 0 0 1 0 6H6a3 3 0 0 1-3-3M7 7h.01M7 17h.01"/>
  </g>,
)

export const Settings = /* @__PURE__ */ createUiIcon(
  'settings',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 12a4 4 0 1 0 8 0a4 4 0 0 0-8 0"/>
    <path d="m20.35 8.92l-.37-.2c-.05-.03-.08-.05-.11-.06c-.27-.17-.5-.39-.67-.66c-.02-.03-.03-.06-.07-.12c-.03-.05-.04-.08-.06-.11c-.15-.28-.23-.59-.24-.91v-.13l.01-.43c.01-.68.02-1.02-.08-1.33c-.08-.27-.22-.52-.41-.73c-.22-.24-.52-.41-1.11-.76l-.49-.28c-.6-.34-.89-.51-1.21-.58c-.28-.06-.56-.05-.84.01c-.31.07-.61.24-1.19.59l-.01.01l-.35.21c-.06.03-.08.05-.11.06c-.28.16-.59.24-.91.25h-.26c-.32-.01-.63-.09-.91-.25c-.03-.01-.05-.03-.11-.06l-.36-.22c-.59-.35-.88-.53-1.2-.6c-.27-.06-.56-.06-.84-.01c-.32.07-.61.24-1.21.59l-.49.28c-.59.35-.89.52-1.1.76c-.19.21-.33.46-.41.73c-.1.31-.09.65-.08 1.33l.01.43v.13c-.01.31-.09.63-.24.91c-.02.03-.03.06-.06.11c-.04.06-.05.09-.07.11c-.17.27-.4.5-.67.67c-.03.01-.06.03-.11.06l-.37.2c-.6.33-.9.5-1.12.74c-.19.21-.34.46-.43.73c-.1.3-.1.65-.1 1.34l.01.56c0 .68 0 1.02.1 1.33c.09.27.23.51.43.72c.22.24.51.4 1.11.74l.36.2c.06.03.09.05.12.06c.27.17.5.4.67.67c.02.02.03.05.07.12c.03.06.05.09.07.12c.14.27.22.58.23.9v.13l-.01.41c-.01.69-.02 1.03.08 1.34c.08.27.22.52.41.73c.22.24.52.41 1.11.76l.49.28c.6.34.89.51 1.21.58c.28.06.56.05.84-.01c.32-.07.61-.24 1.2-.6l.35-.21c.06-.03.08-.05.11-.06c.28-.16.59-.24.91-.25c.03-.01.06-.01.13-.01c.06 0 .1 0 .13.01c.32.01.63.09.91.25c.02.01.05.03.09.05l.38.23c.59.35.88.53 1.2.6c.28.06.56.06.84.01c.32-.07.62-.24 1.21-.59l.49-.28c.59-.35.89-.52 1.1-.76c.19-.21.33-.46.41-.73c.1-.3.09-.64.08-1.32l-.01-.44v-.13c.01-.32.09-.63.24-.91c.02-.03.03-.06.06-.11c.04-.06.05-.09.07-.11c.17-.28.4-.5.67-.67c.03-.01.06-.03.11-.06h.01l.36-.2c.6-.33.9-.5 1.12-.74c.19-.21.34-.46.43-.73c.1-.3.1-.64.1-1.32l-.01-.58c0-.68 0-1.02-.1-1.33c-.09-.27-.23-.51-.43-.72c-.21-.24-.51-.4-1.11-.74"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M20.35 8.92c.6.34.9.5 1.11.74c.195.205.342.451.43.72c.1.31.1.65.1 1.33l.01.58c0 .68 0 1.02-.1 1.32c-.092.27-.238.519-.43.73c-.22.24-.52.41-1.12.74l-.36.2h-.01c-.035.021-.071.047-.11.06c-.27.17-.504.396-.67.67c-.03.03-.047.075-.07.11c-.021.036-.037.075-.06.11a2.1 2.1 0 0 0-.24.91v.13l.01.44l.001.089c.006.378.039.869-.081 1.231c-.08.271-.22.52-.41.73c-.21.24-.51.41-1.1.76l-.49.28c-.36.213-.798.5-1.21.59a2.2 2.2 0 0 1-.84-.01c-.32-.07-.61-.25-1.2-.6l-.38-.23c-.031-.015-.059-.035-.09-.05a1.96 1.96 0 0 0-.91-.25a.6.6 0 0 0-.26 0c-.318.01-.633.092-.91.25c-.039.013-.073.042-.11.06l-.35.21c-.355.217-.79.51-1.2.6a2 2 0 0 1-.84.01c-.32-.07-.61-.24-1.21-.58l-.49-.28c-.59-.35-.89-.52-1.11-.76c-.19-.21-.33-.459-.41-.73c-.12-.372-.087-.862-.081-1.248l.001-.092l.01-.41v-.13a2.1 2.1 0 0 0-.23-.9a1 1 0 0 1-.07-.12c-.022-.038-.038-.088-.07-.12a2.14 2.14 0 0 0-.67-.67c-.042-.014-.081-.04-.12-.06l-.36-.2c-.6-.34-.89-.5-1.11-.74a1.9 1.9 0 0 1-.43-.72c-.1-.31-.1-.65-.1-1.33L2 11.73c0-.69 0-1.04.1-1.34c.092-.27.238-.519.43-.73c.22-.24.52-.41 1.12-.74l.37-.2c.035-.021.071-.047.11-.06c.271-.171.499-.399.67-.67c.03-.03.047-.075.07-.11c.021-.036.037-.075.06-.11c.148-.281.23-.592.24-.91v-.13l-.01-.43l-.001-.089c-.006-.385-.038-.871.081-1.241c.08-.271.22-.52.41-.73c.21-.24.51-.41 1.1-.76l.49-.28c.6-.35.89-.52 1.21-.59c.277-.049.565-.051.84.01c.32.07.61.25 1.2.6l.36.22c.037.018.071.047.11.06c.277.158.592.24.91.25h.26c.318-.01.633-.092.91-.25c.039-.013.073-.042.11-.06l.35-.21l.01-.01c.352-.212.785-.499 1.19-.59c.276-.059.563-.069.84-.01c.32.07.61.24 1.21.58l.49.28c.59.35.89.52 1.11.76c.19.21.33.459.41.73c.119.37.087.856.081 1.241l-.001.089l-.01.43v.13c.009.318.091.629.24.91c.023.035.039.074.06.11c.026.039.044.081.07.12c.169.268.402.491.67.66c.039.013.075.039.11.06Zm-7.386-.805c.022 0 .026-.035.004-.039a4 4 0 0 0-1.662-.058c-.024.004-.021.04.003.04a4 4 0 0 0-1.447.559c.018-.016-.003-.043-.024-.032a4 4 0 0 0-1.567 1.86c-.008.021.02.038.034.02a4 4 0 0 0-.189.572q0-.016-.017-.021q-.017 0-.022.015a4 4 0 0 0-.059 1.663c.005.026.045.019.04-.006a4 4 0 0 0 .603 1.517c-.012-.018-.042-.088-.07-.071a.02.02 0 0 0-.006.028a4 4 0 0 0 1.86 1.567c.021.009.037-.017.022-.033q.276.116.567.188c-.021.002-.025.034-.003.039a4 4 0 0 0 1.663.059a.02.02 0 0 0 .017-.021q-.002-.016-.018-.019a4 4 0 0 0 1.442-.557c-.013.018.008.041.027.03a4.03 4.03 0 0 0 1.567-1.86c.004-.008.002-.019-.006-.024q-.012-.008-.025 0q.115-.275.187-.565c.004.02.034.024.039.002c.136-.544.156-1.11.058-1.662c-.004-.021-.036-.023-.04-.001a4 4 0 0 0-.556-1.44a.02.02 0 0 0 .026-.001a.02.02 0 0 0 .003-.026a4.03 4.03 0 0 0-1.86-1.567a.02.02 0 0 0-.024.007c-.006.007-.005.018.001.025a4 4 0 0 0-.568-.188"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m20.35 8.92l-.37-.2c-.05-.03-.08-.05-.11-.06c-.27-.17-.5-.39-.67-.66c-.02-.03-.03-.06-.07-.12c-.03-.05-.04-.08-.06-.11c-.15-.28-.23-.59-.24-.91v-.13l.01-.43c.01-.68.02-1.02-.08-1.33c-.08-.27-.22-.52-.41-.73c-.22-.24-.52-.41-1.11-.76l-.49-.28c-.6-.34-.89-.51-1.21-.58c-.28-.06-.56-.05-.84.01c-.31.07-.61.24-1.19.59l-.01.01l-.35.21c-.06.03-.08.05-.11.06c-.28.16-.59.24-.91.25h-.26c-.32-.01-.63-.09-.91-.25c-.03-.01-.05-.03-.11-.06l-.36-.22c-.59-.35-.88-.53-1.2-.6c-.27-.06-.56-.06-.84-.01c-.32.07-.61.24-1.21.59l-.49.28c-.59.35-.89.52-1.1.76c-.19.21-.33.46-.41.73c-.1.31-.09.65-.08 1.33l.01.43v.13c-.01.31-.09.63-.24.91c-.02.03-.03.06-.06.11c-.04.06-.05.09-.07.11c-.17.27-.4.5-.67.67c-.03.01-.06.03-.11.06l-.37.2c-.6.33-.9.5-1.12.74c-.19.21-.34.46-.43.73c-.1.3-.1.65-.1 1.34l.01.56c0 .68 0 1.02.1 1.33c.09.27.23.51.43.72c.22.24.51.4 1.11.74l.36.2c.06.03.09.05.12.06c.27.17.5.4.67.67c.02.02.03.05.07.12c.03.06.05.09.07.12c.14.27.22.58.23.9v.13l-.01.41c-.01.69-.02 1.03.08 1.34c.08.27.22.52.41.73c.22.24.52.41 1.11.76l.49.28c.6.34.89.51 1.21.58c.28.06.56.05.84-.01c.32-.07.61-.24 1.2-.6l.35-.21c.06-.03.08-.05.11-.06c.28-.16.59-.24.91-.25c.03-.01.06-.01.13-.01c.06 0 .1 0 .13.01c.32.01.63.09.91.25c.02.01.05.03.09.05l.38.23c.59.35.88.53 1.2.6c.28.06.56.06.84.01c.32-.07.62-.24 1.21-.59l.49-.28c.59-.35.89-.52 1.1-.76c.19-.21.33-.46.41-.73c.1-.3.09-.64.08-1.32l-.01-.44v-.13c.01-.32.09-.63.24-.91c.02-.03.03-.06.06-.11c.04-.06.05-.09.07-.11c.17-.28.4-.5.67-.67c.03-.01.06-.03.11-.06h.01l.36-.2c.6-.33.9-.5 1.12-.74c.19-.21.34-.46.43-.73c.1-.3.1-.64.1-1.32l-.01-.58c0-.68 0-1.02-.1-1.33c-.09-.27-.23-.51-.43-.72c-.21-.24-.51-.4-1.11-.74M8 12a4 4 0 1 0 8 0a4 4 0 0 0-8 0"/>
  </g>,
)

export const Settings2 = /* @__PURE__ */ createUiIcon(
  'slider-2',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11"/>
    <path d="M8 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m6 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m-8 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M10 8a2 2 0 1 1-.001-3.999A2 2 0 0 1 10 8m6 6a2 2 0 1 1-.001-3.999A2 2 0 0 1 16 14m-8 6a2 2 0 1 1-.001-3.999A2 2 0 0 1 8 20"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m6 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0m-8 6a2 2 0 1 0 4 0a2 2 0 0 0-4 0M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11"/>
  </g>,
)

export const Shapes = /* @__PURE__ */ createUiIcon(
  'shapes',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m9.248 5.872l1.197 1.796c.665.997-.05 2.332-1.248 2.332H6.803C5.605 10 4.89 8.665 5.555 7.668l1.197-1.796a1.5 1.5 0 0 1 2.496 0"/>
    <path d="M3 17a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm10 0a4 4 0 1 0 8 0a4 4 0 0 0-8 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m9.248 5.872l1.197 1.796A1.5 1.5 0 0 1 9.197 10H6.803a1.5 1.5 0 0 1-1.248-2.332l1.197-1.796a1.5 1.5 0 0 1 2.496 0M13 17a4 4 0 1 1 8 0a4 4 0 0 1-8 0M3 17a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 17a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm10 0a4 4 0 1 0 8 0a4 4 0 0 0-8 0M9.248 5.872l1.197 1.796c.665.997-.05 2.332-1.248 2.332H6.803C5.605 10 4.89 8.665 5.555 7.668l1.197-1.796a1.5 1.5 0 0 1 2.496 0"/>
  </g>,
)

export const ShieldAlert = /* @__PURE__ */ createUiIcon(
  'shield-warning',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 8v4m0 3h.01"/>
    <path d="M12 3h4a4 4 0 0 1 4 4v3c0 5.5-3.5 9-8 11c-4.5-2-8-5.5-8-11V7a4 4 0 0 1 4-4z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 3h4a4 4 0 0 1 4 4v3c-.003 5.351-3.324 8.92-8 11c-4.676-2.08-7.997-5.649-8-11V7a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 3h4a4 4 0 0 1 4 4v3c0 5.5-3.5 9-8 11c-4.5-2-8-5.5-8-11V7a4 4 0 0 1 4-4zm0 5v4m0 3h.01"/>
  </g>,
)

export const ShieldCheck = /* @__PURE__ */ createUiIcon(
  'shield-check',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m9 11l2 2l4-4"/>
    <path d="M12 3h4a4 4 0 0 1 4 4v3c0 5.5-3.5 9-8 11c-4.5-2-8-5.5-8-11V7a4 4 0 0 1 4-4z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 3h4a4 4 0 0 1 4 4v3c-.003 5.351-3.324 8.92-8 11c-4.676-2.08-7.997-5.649-8-11V7a4 4 0 0 1 4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 3h4a4 4 0 0 1 4 4v3c0 5.5-3.5 9-8 11c-4.5-2-8-5.5-8-11V7a4 4 0 0 1 4-4zm-3 8l2 2l4-4"/>
  </g>,
)

export const Sigma = /* @__PURE__ */ createUiIcon(
  'function',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M17 4c-3 0-3 0-4 4l-2 8c-1 4-1 4-4 4m2-10h7"/>,
)

export const Sparkles = /* @__PURE__ */ createUiIcon(
  'sparkles',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M17 3c0 3.75.25 4 4 4c-3.75 0-4 .25-4 4c0-3.75-.25-4-4-4c3.75 0 4-.25 4-4"/>
    <path d="M9 9c0 3 3 6 6 6c-3 0-6 3-6 6c0-3-3-6-6-6c3 0 6-3 6-6"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M21 7c-3.75 0-4 .25-4 4c0-3.75-.25-4-4-4c3.75 0 4-.25 4-4c0 3.75.25 4 4 4m-6 8c-3.008.003-5.997 2.992-6 6c-.003-3.008-2.992-5.997-6-6c3.008-.003 5.997-2.992 6-6c.003 3.008 2.992 5.997 6 6"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 9c0 3 3 6 6 6c-3 0-6 3-6 6c0-3-3-6-6-6c3 0 6-3 6-6m8-6c0 3.75.25 4 4 4c-3.75 0-4 .25-4 4c0-3.75-.25-4-4-4c3.75 0 4-.25 4-4"/>
  </g>,
)

export const Square = /* @__PURE__ */ createUiIcon(
  'square',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
)

export const SquarePen = /* @__PURE__ */ createUiIcon(
  'note-edit',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 15v-3l9-9l3 3l-9 9Zm6-9l3 3"/>
    <path d="M11 4H8a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4v-3"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 15v-3l9-9l3 3l-9 9Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M11 4H8a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4v-3M9 15v-3l9-9l3 3l-9 9Zm6-9l3 3"/>
  </g>,
)

export const SquareTerminal = /* @__PURE__ */ createUiIcon(
  'window-terminal',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m7 12l2 2l-2 2m6 0h4"/>
    <path d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zm0 0h18"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zm0 0h18M7 12l2 2l-2 2m6 0h4"/>
  </g>,
)
export { SquareTerminal as TerminalSquare }

export const Star = /* @__PURE__ */ createUiIcon(
  'star',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m12 3l3 6l7 1l-5 5l1 6l-6-3l-6 3l1-6l-5-5l7-1Z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m15 9l7 1l-5 5l1 6l-6-3l-6 3l1-6l-5-5l7-1l3-6Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m12 3l3 6l7 1l-5 5l1 6l-6-3l-6 3l1-6l-5-5l7-1Z"/>
  </g>,
)

export const Strikethrough = /* @__PURE__ */ createUiIcon(
  'strikethrough',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 12h16"/>
    <path d="M16 6a5 5 0 1 0-8 6m8 0a5 5 0 0 1-8 6"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M16 6a5 5 0 1 0-8 6m8 0a5 5 0 0 1-8 6m-4-6h16"/>,
)

export const Sun = /* @__PURE__ */ createUiIcon(
  'sun',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M19 12h2m-4.05 4.95l1.414 1.414M12 19v2m-4.95-4.05l-1.414 1.414M5 12H3m4.05-4.95L5.636 5.636M12 5V3m4.95 4.05l1.414-1.414"/>
    <path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 12a3 3 0 1 1 6 0a3 3 0 0 1-6 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0m10 0h2m-4.05 4.95l1.414 1.414M12 19v2m-4.95-4.05l-1.414 1.414M5 12H3m4.05-4.95L5.636 5.636M12 5V3m4.95 4.05l1.414-1.414"/>
  </g>,
)

export const Tag = /* @__PURE__ */ createUiIcon(
  'tag',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M8 9a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
    <path d="M8 4h2c1.28 0 2.36.36 3 1l4 4a4.243 4.243 0 0 1 0 6l-2 2a4.243 4.243 0 0 1-6 0l-4-4c-.64-.64-1-1.72-1-3V8a4 4 0 0 1 4-4"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M10 4c1.041 0 2.236.237 3 1l4 4a4.24 4.24 0 0 1 0 6l-2 2a4.24 4.24 0 0 1-6 0l-4-4c-.763-.764-1-1.959-1-3V8a4 4 0 0 1 4-4Zm-1 6a1 1 0 1 0 0-2a1 1 0 0 0 0 2"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 4h2c1.28 0 2.36.36 3 1l4 4a4.243 4.243 0 0 1 0 6l-2 2a4.243 4.243 0 0 1-6 0l-4-4c-.64-.64-1-1.72-1-3V8a4 4 0 0 1 4-4m0 5a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/>
  </g>,
)

export const Terminal = /* @__PURE__ */ createUiIcon(
  'terminal',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m7 9l3 3l-3 3m6 0h4"/>
    <path d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Zm4 0l3 3l-3 3m6 0h4"/>
  </g>,
)

export const TextColor = /* @__PURE__ */ createUiIcon(
  'text-color',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 20h16"/>
    <path d="m8 16l4-12l4 12m-6-4h4"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m8 16l4-12l4 12m-6-4h4M4 20h16"/>,
)

export const TextSelect = /* @__PURE__ */ createUiIcon(
  'scan-text',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 8h10M7 12h10M7 16h6"/>
    <path d="M3 7a4 4 0 0 1 4-4m10 0a4 4 0 0 1 4 4m0 10a4 4 0 0 1-4 4M7 21a4 4 0 0 1-4-4"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 7a4 4 0 0 1 4-4m10 0a4 4 0 0 1 4 4m0 10a4 4 0 0 1-4 4M7 21a4 4 0 0 1-4-4m4-9h10M7 12h10M7 16h6"/>,
)

export const ToggleRight = /* @__PURE__ */ createUiIcon(
  'toggle-right',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M12 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
    <path d="M3 12a6 6 0 0 1 6-6h6a6 6 0 1 1 0 12H9a6 6 0 0 1-6-6"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 6h6a6 6 0 1 1 0 12H9A6 6 0 1 1 9 6m6 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a6 6 0 0 1 6-6h6a6 6 0 1 1 0 12H9a6 6 0 0 1-6-6m9 0a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/>
  </g>,
)

export const Trash2 = /* @__PURE__ */ createUiIcon(
  'trash',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 6h16M8 6a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3"/>
    <path d="M6 6v11a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4V6"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M18 6v11a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V6Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 6v11a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4V6M4 6h16M8 6a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3"/>
  </g>,
)

export const Undo2 = /* @__PURE__ */ createUiIcon(
  'undo',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 15a7.616 7.616 0 1 0 0-6m6 0H5V3"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M4.384 12a7.617 7.617 0 1 1 15.233 0a7.617 7.617 0 1 1-15.233 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 15a7.616 7.616 0 1 0 0-6m6 0H5V3"/>
  </g>,
)

export const Upload = /* @__PURE__ */ createUiIcon(
  'upload',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M4 16a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4"/>
    <path d="m16 8l-4-4l-4 4m4-4v12"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m16 8l-4-4l-4 4m4-4v12m-8 0a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4"/>,
)

export const User = /* @__PURE__ */ createUiIcon(
  'user',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M6 21a6 6 0 1 1 12 0"/>
    <path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M8 7a4 4 0 1 1 8 0a4 4 0 0 1-8 0M6 21a6 6 0 1 1 12 0Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21a6 6 0 1 1 12 0"/>
  </g>,
)
export { User as UserRound }

export const UserCircle = /* @__PURE__ */ createUiIcon(
  'circle-user',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M9 10a3 3 0 1 0 6 0a3 3 0 0 0-6 0m-2 9a7.25 7.25 0 0 1 10 0"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M12 21a9 9 0 0 1-9-9a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m6-2a3 3 0 1 0 6 0a3 3 0 0 0-6 0m-2 9a7.25 7.25 0 0 1 10 0"/>
  </g>,
)

export const Users = /* @__PURE__ */ createUiIcon(
  'users',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M15 3a4 4 0 1 1 0 8m1 4c2.761 0 5 2.686 5 6"/>
    <path d="M5 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M3 21a6 6 0 1 1 12 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M5 7a4 4 0 1 1 8 0a4 4 0 0 1-8 0M3 21a6 6 0 1 1 12 0Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M3 21a6 6 0 1 1 12 0m0-18a4 4 0 1 1 0 8m1 4c2.761 0 5 2.686 5 6"/>
  </g>,
)

export const Variable = /* @__PURE__ */ createUiIcon(
  'variable',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m9 9l6 6m0-6l-6 6"/>
    <path d="M7 5C3 9 3 15 7 19M17 5c4 4 4 10 0 14"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7 5C3 9 3 15 7 19M17 5c4 4 4 10 0 14M9 9l6 6m0-6l-6 6"/>,
)

export const Webhook = /* @__PURE__ */ createUiIcon(
  'webhook',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M16 7a4 4 0 1 0-8 0v10"/>
    <path d="M4 17a4 4 0 1 0 8 0h4m0 4a4 4 0 1 0 0-8a4 4 0 0 1-4-4V7"/>
  </g>,
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 17a4 4 0 1 0 8 0h4m0 4a4 4 0 1 0 0-8a4 4 0 0 1-4-4V7m4 0a4 4 0 1 0-8 0v10"/>,
)

export const Workflow = /* @__PURE__ */ createUiIcon(
  'workflow',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 11v2a4 4 0 0 0 4 4h2"/>
    <path d="M3 5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm10 10a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2Z"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm10 10a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm10 10a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2Zm-6-4v2a4 4 0 0 0 4 4h2"/>
  </g>,
)

export const Wrench = /* @__PURE__ */ createUiIcon(
  'wrench',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m12 15l-5 5a2.121 2.121 0 1 1-3-3l5-5"/>
    <path d="M9 12a5.385 5.385 0 0 1 7-7l-2 2l3 3l2-2a5.385 5.385 0 0 1-7 7"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M9 12a5.386 5.386 0 0 1 7-7l-2 2l3 3l2-2a5.386 5.386 0 0 1-7 7l-5 5a2.122 2.122 0 0 1-3-3Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 12a5.385 5.385 0 0 1 7-7l-2 2l3 3l2-2a5.385 5.385 0 0 1-7 7m0 0l-5 5a2.121 2.121 0 1 1-3-3l5-5"/>
  </g>,
)

export const X = /* @__PURE__ */ createUiIcon(
  'close',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m6 6l12 12m0-12L6 18"/>,
)
export { X as XIcon }

export const XCircle = /* @__PURE__ */ createUiIcon(
  'circle-close',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="m9 9l6 6m0-6l-6 6"/>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 12a9 9 0 0 1 9-9a9 9 0 0 1 9 9a9 9 0 0 1-9 9a9 9 0 0 1-9-9"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m6-3l6 6m0-6l-6 6"/>
  </g>,
)

export const Zap = /* @__PURE__ */ createUiIcon(
  'zap',
  <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m9.375 8.5l-3.13 3.935A.965.965 0 0 0 7 14h1.25a2 2 0 0 1 2 2v3c0 .661.833.952 1.245.435l6.26-7.87A.965.965 0 0 0 17 10h-1.25a2 2 0 0 1-2-2V5c0-.661-.833-.952-1.245-.435z"/>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="m9.375 8.5l3.13-3.935A.699.699 0 0 1 13.75 5v3a2 2 0 0 0 2 2H17a.965.965 0 0 1 .755 1.565l-6.26 7.87A.699.699 0 0 1 10.25 19v-3a2 2 0 0 0-2-2H7a.965.965 0 0 1-.755-1.565Z"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m9.375 8.5l-3.13 3.935A.965.965 0 0 0 7 14h1.25a2 2 0 0 1 2 2v3c0 .661.833.952 1.245.435l6.26-7.87A.965.965 0 0 0 17 10h-1.25a2 2 0 0 1-2-2V5c0-.661-.833-.952-1.245-.435z"/>
  </g>,
)

export const ZoomIn = /* @__PURE__ */ createUiIcon(
  'zoom-in',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 10h6m-3-3v6"/>
    <path d="M3 10a7 7 0 1 0 14 0a7 7 0 0 0-14 0m12 5l6 6"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 10a7 7 0 1 1 14 0a7 7 0 0 1-14 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 10a7 7 0 1 0 14 0a7 7 0 0 0-14 0m12 5l6 6M7 10h6m-3-3v6"/>
  </g>,
)

export const ZoomOut = /* @__PURE__ */ createUiIcon(
  'zoom-out',
  <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path strokeOpacity=".4" d="M7 10h6"/>
    <path d="M3 10a7 7 0 1 0 14 0a7 7 0 0 0-14 0m12 5l6 6"/>
  </g>,
  <g fill="none">
    <path fill="currentColor" fillOpacity=".2" d="M3 10a7 7 0 1 1 14 0a7 7 0 0 1-14 0"/>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3 10a7 7 0 1 0 14 0a7 7 0 0 0-14 0m12 5l6 6M7 10h6"/>
  </g>,
)
