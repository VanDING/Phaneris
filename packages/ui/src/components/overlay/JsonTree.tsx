import JsonView from '@uiw/react-json-view'
import { vscodeTheme } from '@uiw/react-json-view/vscode'
import { githubLightTheme } from '@uiw/react-json-view/githubLight'
import { Check, Copy } from '../icons/coolicons'

export default function JsonTree({ value, theme, collapsed }: {
  value: object
  theme?: 'light' | 'dark'
  collapsed: boolean | number
}) {
  if (!theme) return <JsonView value={value} collapsed={collapsed} style={{ background: 'transparent', color: 'inherit' }} />
  const style = {
    ...(theme === 'dark' ? vscodeTheme : githubLightTheme),
    '--w-rjv-font-family': 'var(--font-mono, ui-monospace, monospace)',
    '--w-rjv-background-color': 'transparent',
  }
  return <JsonView value={value} style={style} collapsed={collapsed} enableClipboard displayDataTypes={false} shortenTextAfterLength={100}>
    <JsonView.Copied render={props => (props as Record<string, unknown>)['data-copied']
      ? <Check size={10} onClick={props.onClick} className="ml-1.5 inline-flex cursor-pointer text-success" />
      : <Copy size={10} onClick={props.onClick} className="ml-1.5 inline-flex cursor-pointer text-muted-foreground hover:text-foreground" />} />
  </JsonView>
}
