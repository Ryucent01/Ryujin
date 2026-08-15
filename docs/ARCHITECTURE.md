# Ryujin Architecture Documentation

## System Overview

Ryujin is an autonomous AI agent ecosystem designed for system management, remote control, and automated workflow orchestration.

```
┌─────────────────────────────────────────────────────────────┐
│                    User Interface / Client                  │
│       ┌─────────────────┐       ┌──────────────────────┐   │
│       │ Next.js Web Dashboard │       │ Telegram Bot Client  │   │
│       └────────┬────────┘       └──────────┬───────────┘   │
└────────────────┼───────────────────────────┼───────────────┘
                 │                           │
                 ▼                           ▼
┌─────────────────────────────────────────────────────────────┐
│                    Bouncer Relay Server                     │
│    - Session Management  - Redis/Key-Value Backlog Sync    │
│    - Pair Key Authorization - WebSockets & REST Relays      │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                       Ryujin Agent                          │
│   - Multi-LLM Provider Router (OpenAI / Anthropic / Gemini) │
│   - Dynamic Tool Execution Engine & Process Scheduler       │
│   - Local Telemetry, SQLite Storage, System Commands        │
└─────────────────────────────────────────────────────────────┘
```

## Core Components

### 1. Ryujin Core Agent (`agent.ts`)
The primary execution daemon that handles multi-modal AI model calls, system commands, dynamic skill loading, memory pruning, and hardware telemetry monitoring.

### 2. Bouncer Relay (`bouncer/server.js`)
An Express & Socket.IO relay server facilitating secure remote access across firewalls, pairing keys verification, and message queue backlogs.

### 3. Telegram Integration (`telegram.ts`)
A dedicated bot service parsing user commands, processing image inputs, managing chat contexts, and relaying real-time notifications.

### 4. Next.js Dashboard (`src/app/`)
A responsive web application enabling visual telemetry visualization, agent status toggling, and interactive command execution.

## Communication Patterns

1. **Direct Local Command**: User interacts directly via system shell or local agent scripts.
2. **Relayed Web Socket Stream**: Web UI connects to Bouncer via Socket.IO for real-time telemetry streaming and command execution.
3. **Telegram Polling/Webhook**: Telegram messages are ingested, parsed into tool executions or AI prompts, and responded to asynchronously.
