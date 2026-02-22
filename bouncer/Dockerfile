# Multi-stage build for Ryujin Bouncer
FROM node:18-alpine AS builder

WORKDIR /app

# Install build dependencies if needed for native modules
RUN apk add --no-cache python3 make g++

# Copy package files and install dependencies
COPY package*.json ./
RUN npm install

# Final production stage
FROM node:18-alpine

WORKDIR /app

# Install production dependencies only
COPY package*.json ./
RUN npm install --only=production

# Copy built application
COPY . .

# Create directory for persistent pairing and mapping files
RUN mkdir -p /app/data && chown node:node /app/data

EXPOSE 4003

USER node

CMD ["node", "server.js"]
