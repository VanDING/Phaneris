# Computer Use

On a local Windows x64 desktop, attach the narrowest target needed for one turn. Use **App window** beside the composer. Choose one window, add more windows, choose an application with its dialogs, or select the local desktop. Check the targets, model and content scope before sending.

## What the model receives

A text model receives interface text. A vision-capable model can request window screenshots. A cloud connection may send this content to the provider. Desktop scope can also expose visible window titles and a list of eligible applications. Remove unrelated windows and private material before attaching.

## Window preview and read-only access

Before sending, select **Read-only app** for a reference window. The limit applies to all selected windows and related dialogs in that process for this turn. For example, compare a report and a draft, and allow edits only in the draft application. The agent can compare text from two to four windows or check for changes in one window.

Open **Window preview** to follow the current target in the workbench. Frames stay on this computer, even with a text model. Model screenshot requests are separate. The pointer marks the last action when coordinates are available. The activity list shows actions and outcomes without recording field values. Some windows cannot provide a preview, including administrator windows and windows with detected password controls.

Hiding the preview leaves the task running. Pause to stop further input. When you use the mouse or keyboard, foreground actions wait briefly for a quiet interval. Interacting with the target may require a fresh observation.

## Working with a target

- For a draft, say “Fill the subject and body. Leave the message unsent.” Input alone never authorizes sending. Enter and shortcuts can submit forms.
- For a cross-monitor drag, attach both windows and keep both endpoints visible. Visual gestures require vision and a writable session.
- For file delivery, select files in the composer or attach the File Explorer window containing the selection. Specify copy, move, import or upload and the destination. Verify that the receiving app actually processed the files.
- Select an administrator window explicitly. Only you can approve Windows UAC. Credential entry and the secure desktop remain outside the supported scope.

## Control and recovery

[Session permissions](phaneris://docs/core-concepts/permissions) still apply. Explore permits observation only. In Guarded, a failed risk check requires confirmation. Choosing a window sets a target and does not grant consent for every action.

Pause, take over, stop or press `Ctrl+Alt+Esc`. Changing mode or model connection ends desktop control for the turn. A target expires after two idle minutes or ten minutes in total. If an action has an uncertain outcome, check the app before acknowledging it. Repeating it could send or move something twice.

For a web page in Phaneris, see [Browser](phaneris://docs/browser/overview).
