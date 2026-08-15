FROM node:20-alpine

WORKDIR /app

# Convert Visio files to PDF for browser preview and preserve Chinese labels.
RUN apk add --no-cache libreoffice-draw libvisio font-noto-cjk

COPY package*.json ./
RUN npm install --production

COPY src ./src

RUN mkdir -p /app/uploads

EXPOSE 3001

CMD ["node", "src/server.js"]
