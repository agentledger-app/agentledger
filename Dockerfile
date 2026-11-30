FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV PORT=4317
ENV HOSTNAME=0.0.0.0
EXPOSE 4317
VOLUME ["/app/data"]
CMD ["npm", "start"]
