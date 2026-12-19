import pino from 'pino'
import { config } from './config.ts'

// Em stdio, stdout é o canal JSON-RPC do MCP: todo log vai para stderr (fd 2).
export const logger = pino({ level: config.logLevel }, pino.destination(2))
