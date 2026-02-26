FROM electronuserland/builder:20-wine

WORKDIR /project

# Install dependencies first (cached layer unless package.json changes)
COPY package*.json ./
RUN npm ci

# Copy source and build
COPY . .

RUN npm run build && \
    npx electron-builder --win --publish never
