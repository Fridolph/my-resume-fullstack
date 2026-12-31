# 从仓库根目录构建。生产部署仅拉取 web、admin、server 三个目标。
ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE} AS workspace
WORKDIR /app
ENV CI=true NUXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/admin/package.json apps/admin/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/common/package.json packages/common/
COPY packages/config/package.json packages/config/
COPY packages/ui/package.json packages/ui/
COPY packages/utils/package.json packages/utils/
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" --no-audit --no-fund

FROM workspace AS frontend
RUN --mount=type=cache,target=/pnpm/store \
    pnpm install --store-dir /pnpm/store --frozen-lockfile --ignore-scripts
COPY packages/ packages/
RUN pnpm --filter @rs/common build && pnpm --filter @rs/utils build

FROM frontend AS web-build
COPY apps/web/ apps/web/
RUN pnpm --filter @rs/web build

FROM frontend AS admin-build
COPY apps/admin/ apps/admin/
RUN pnpm --filter @rs/admin build

FROM ${NODE_IMAGE} AS nuxt
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app
USER node
CMD ["node", ".output/server/index.mjs"]

FROM nuxt AS web
COPY --from=web-build /app/apps/web/.output ./.output
ENV PORT=4041
EXPOSE 4041

FROM nuxt AS admin
COPY --from=admin-build /app/apps/admin/.output ./.output
ENV PORT=4047
EXPOSE 4047

# 仅构建 API 和 common。@rs/ui/pdf 是独立的 ESM 入口，只依赖 common。
FROM workspace AS server-deps
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,target=/pnpm/store \
    pnpm --filter @rs/server --filter @rs/common install --store-dir /pnpm/store --frozen-lockfile --ignore-scripts
# Prisma 根据 tsconfig 推断生成文件的 import 后缀，必须先提供 CommonJS 配置。
COPY apps/server/prisma.config.ts apps/server/tsconfig.json apps/server/
COPY apps/server/prisma/ apps/server/prisma/
# 直接调用安装好的 CLI，避免 pnpm 在筛选安装后再次同步整个工作区。
RUN cd apps/server && node_modules/.bin/prisma generate
COPY packages/ui/pdf/ packages/ui/pdf/
RUN mkdir -p packages/ui/node_modules/@rs && ln -s /app/packages/common packages/ui/node_modules/@rs/common

FROM server-deps AS server-build
COPY packages/common/ packages/common/
COPY apps/server/ apps/server/
RUN npm --prefix packages/common run build && npm --prefix apps/server run build

# 保留 Chromium 沙箱。浏览器由锁定版本的 Playwright 安装，PDF 需要中文字体。
FROM ${NODE_IMAGE} AS server
WORKDIR /app
ENV NODE_ENV=production PORT=4049 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --from=server-deps /app/node_modules ./node_modules
COPY --from=server-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=server-deps /app/packages/common/node_modules ./packages/common/node_modules
COPY --from=server-deps /app/packages/common/package.json ./packages/common/
COPY --from=server-deps /app/packages/ui ./packages/ui
WORKDIR /app/apps/server
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl fonts-noto-cjk \
    && node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node static/upload
COPY --from=server-deps /app/apps/server/prisma ./prisma
COPY --from=server-deps /app/apps/server/prisma.config.ts ./
COPY --from=server-build /app/packages/common/dist /app/packages/common/dist
COPY --from=server-build /app/apps/server/dist ./dist
COPY deploy/ecs/bootstrap.cjs ./
USER node
# 在最终用户和文件布局下检查生成的 Prisma Client、workspace 链接和 API 模块。
RUN node -e "require('./dist/generated/prisma/client');require('./dist/resume/resume-pdf.service')"
EXPOSE 4049
CMD ["node", "dist/main.js"]
