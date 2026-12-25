FROM node:22-alpine
COPY mcp/server.js /app/server.js
USER node
CMD ["node", "/app/server.js"]
