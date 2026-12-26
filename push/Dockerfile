FROM oven/bun:1.4.5
WORKDIR /app
COPY push/package.json push/bun.lock ./push/
RUN cd push && bun install --frozen-lockfile
COPY src ./src
COPY push/server.ts ./push/
CMD ["bun", "push/server.ts"]
