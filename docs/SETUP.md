# Setup & Installation Guide

This guide walks you through configuring and launching Ryujin on your local workstation or server.

## Prerequisites

- **Node.js**: v18.0.0 or higher
- **npm**: v9.0.0 or higher
- **Docker & Docker Compose** *(optional for containerized deployment)*

## Environment Configuration

Create a `.env.local` file in the root directory:

```env
# AI Model Provider Keys
OPENAI_API_KEY=your_openai_key
ANTHROPIC_API_KEY=your_anthropic_key
GEMINI_API_KEY=your_gemini_key

# Telegram Integration
TELEGRAM_BOT_TOKEN=your_telegram_bot_token
TELEGRAM_ALLOWED_USER_ID=123456789

# Bouncer Server Credentials
BOUNCER_URL=http://localhost:3001
PAIRING_KEY=PAIR-123456-ABCD
```

## Running Locally

### 1. Launch Next.js Interface & Agent
```bash
npm install
npm run dev
```

### 2. Start the Agent CLI
```bash
npm run build:agent
node agent.js
```

### 3. Start the Bouncer Relay Server
```bash
cd bouncer
npm install
npm start
```

## Docker Deployment

To run Ryujin inside isolated containers:

```bash
cd bouncer
docker-compose up -d --build
```
