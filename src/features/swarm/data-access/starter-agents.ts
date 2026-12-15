import agents from '../../../../assets/agents/agents.json'
import type { BotDesign } from './chat-agent'

export const STARTER_AGENTS = agents as { id: string; summary: string; design: Omit<BotDesign, 'watch'> }[]
