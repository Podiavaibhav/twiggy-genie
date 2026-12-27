FROM node:22-slim

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000

RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts
COPY dataset ./dataset

RUN pnpm install --frozen-lockfile --prod=false \
  && pnpm --filter @twiggy/database db:generate

EXPOSE 4000

CMD ["sh", "-c", "pnpm --filter @twiggy/database exec prisma migrate deploy --schema prisma/schema.prisma && if [ \"$SEED_ON_BOOT\" = \"1\" ]; then pnpm seed && pnpm demo:users; fi && pnpm --filter @twiggy/api start"]
