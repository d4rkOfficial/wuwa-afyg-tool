import { buildTools } from '$lib/ai/tools'
import { groupToolDefinitions, toolSummary, type ToolGroup } from '$lib/ai/tools/tool-groups'

export const buildToolGroups = (): ToolGroup[] => groupToolDefinitions(buildTools())

export type { ToolGroup }
export { toolSummary }
