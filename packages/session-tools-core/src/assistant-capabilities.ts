/** Shared role contract. Tool publication and Host gates consume this same set. */
export const RESIDENT_TOOL_NAMES = [
  'ask_user',
  'assistant_capabilities', 'assistant_inspect', 'assistant_configure',
  'project_memory_append',
  'assistant_work', 'assistant_cancel_work', 'assistant_worker_options', 'assistant_worker_control', 'assistant_delivery_ack',
  'assistant_coordinate', 'task_amend', 'task_query', 'task_control', 'task_verify',
  'tool_search', 'report_progress', 'read', 'grep', 'find', 'ls',
  'source_list_resources', 'source_read_resource', 'source_list_prompts', 'source_get_prompt', 'source_activate',
  'source_oauth_trigger', 'source_google_oauth_trigger', 'source_slack_oauth_trigger', 'source_microsoft_oauth_trigger', 'source_credential_prompt',
] as const

export interface AssistantCapabilityView {
  workerScheduling?: { capacity: number; occupied: number; queued: number; paused: number }
  role: 'resident_assistant'
  workspaceId: string
  revision: string
  tools: string[]
  history: { scope: 'workspace'; originals: true; toolsAndErrors: false; unmemorized: true; permissionSource: 'host' }
  businessExecution: 'worker'
  workerPermissionCeiling: 'safe' | 'ask' | 'allow-all'
}
