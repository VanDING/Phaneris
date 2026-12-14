# Computer Use

Use the local Windows x64 desktop only for the user's requested task and current grant. The live schemas of `computer_observe` and `computer_act` describe what this model, session mode and selection support. Use the exact exposed tool names. If only observation is exposed, stay read-only. For the in-app browser see [browser-tools.md](./browser-tools.md).

## Observe before acting

- Use `list:true` to identify granted targets and temporary references. A title, a listed application or a file reference alone grants no permission to change anything. Keep unrelated windows and private contents out of model requests. Cloud models may receive visible text and images.
- Inspect the intended target. Use the current observation and element reference. Refresh after navigation, focus or geometry changes. Text models use accessible UI text. Only request a screenshot when supported and needed.
- Verify the result in the application. Input, Enter and shortcuts may have different effects. Drafting does not authorize submission. Confirm any consequential action outside the granted scope.

## Visual actions when exposed

- Window coordinates are fractions of each observed image. For `drag_to`, observe the visible destination first, then the source. Pair the source observation, `e0` and `from` with the destination alias, `destinationObservationId` and `to`. Refresh both after changes.
- For `drop_files`, use the selected file references from the list or `selectedFiles:true` on the selected Explorer window. Observe the destination, use `e0`, the file refs and `to`, and specify the authorized intent (copy, move, import or upload). Verify receipt and processing before declaring success.
- For an explicitly selected administrator window, request `elevate` only if needed and available. Windows UAC and credentials belong to the user. Stop on denial. Never attempt to control the secure desktop.

## Stop and hand back

A grant covers one turn. It can end on a mode or connection change, after two minutes idle or after ten minutes total. Respect pause, takeover and stop (Ctrl+Alt+Esc). After an uncertain action, verify actual state and wait for any required user reconciliation. Never repeat a send, drop or move on speculation.
