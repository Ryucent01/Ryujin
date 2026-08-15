# 🐲 Ryujin: Autonomous AI Agent & System Management Platform

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js CI](https://github.com/Ryucent01/Ryujin/actions/workflows/ci.yml/badge.svg)](https://github.com/Ryucent01/Ryujin/actions)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue.svg)](https://www.typescriptlang.org/)

**Ryujin** is a high-performance, modular autonomous AI agent and system telemetry platform designed for local system control, workflow automation, and multi-model AI interactions across web dashboards and messaging platforms.

---

## 🌟 Key Features

- **Multi-Provider AI Routing**: Seamless fallback across OpenAI (GPT-4o/Codex), Anthropic (Claude 3.5 Sonnet), and Google (Gemini 2.5 Flash).
- **Dynamic Skill Loader**: Modular execution engine capable of dynamically loading custom JavaScript/TypeScript skills at runtime.
- **Telegram Bot Integration**: Full remote control via Telegram messages, voice notes, and photo inputs.
- **Bouncer Relay Architecture**: Secure WebSocket & REST relay server for remote management behind NAT and firewalls.
- **Real-time Hardware Telemetry**: Live tracking of CPU usage, RAM utilization, process lists, and hardware power states.
- **Automated Memory Pruning**: Intelligent token window management ensuring zero-context overflow during extended sessions.

---

## 🏗 System Architecture

```
┌──────────────────┐       ┌────────────────────┐
│   Next.js UI     │       │    Telegram Bot    │
└────────┬─────────┘       └─────────┬──────────┘
         │                           │
         ▼                           ▼
┌───────────────────────────────────────────────┐
│              Bouncer Relay Server             │
└──────────────────────┬────────────────────────┘
                       │
                       ▼
┌───────────────────────────────────────────────┐
│              Ryujin Agent Daemon              │
│   (Skill Loader, Tool Engine, Telemetry)      │
└───────────────────────────────────────────────┘
```

For in-depth architectural details, refer to the [Architecture Guide](docs/ARCHITECTURE.md).

---

## 🚀 Quick Start Guide

### Prerequisites
- Node.js 18.0.0 or higher
- npm 9.0.0 or higher

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/Ryucent01/Ryujin.git
   cd Ryujin
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Set up environment variables**:
   ```bash
   cp .env.local.template .env.local
   ```

4. **Launch development server**:
   ```bash
   npm run dev
   ```

5. **Execute agent CLI**:
   ```bash
   npm run build:agent
   node agent.js
   ```

---

## 🧪 Testing & Verification

Run the automated test suite to verify agent tools, Telegram message handlers, and Bouncer relay state:

```bash
npm test
```

The test runner will execute all unit tests located under `tests/`:

```
# Subtest: Ryujin Agent System Tests
ok 1 - evaluates system rhythm modes
ok 2 - validates dynamic skill configuration structure
ok 3 - formats memory telemetry accurately
ok 4 - prunes conversation history window
# Subtest: Telegram Bot Handler Tests
ok 5 - parses telegram commands correctly
ok 6 - escapes markdown v2 special characters
# Subtest: Bouncer Relay Server Tests
ok 7 - validates pairing key structure
ok 8 - serializes telemetry payload cleanly
```

---

## 📁 Project Structure

```
Ryujin/
├── agent.ts               # Core Agent Daemon logic
├── telegram.ts            # Telegram bot interface
├── build-agent.mjs        # Agent compilation script
├── bouncer/               # Bouncer relay server
│   ├── server.js          # Express & Socket.IO server
│   └── package.json       # Relay dependencies
├── docs/                  # System documentation
│   ├── ARCHITECTURE.md    # Architectural diagrams & flows
│   └── SETUP.md           # Deployment & configuration guide
├── src/                   # Next.js frontend web app
│   ├── app/               # Next.js App Router pages
│   ├── components/        # React components
│   └── lib/               # Utility modules
├── tests/                 # Unit test suite
│   ├── agent.test.ts      # Agent unit tests
│   ├── telegram.test.ts   # Telegram handler tests
│   └── bouncer.test.ts    # Bouncer relay tests
├── CONTRIBUTING.md        # Contribution guidelines
├── LICENSE                # MIT License
└── package.json           # Root manifest & scripts
```

---

## 📄 License

This project is open-source and licensed under the [MIT License](LICENSE).
