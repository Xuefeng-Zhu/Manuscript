FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && ffmpeg -hide_banner -encoders | grep -q libx264
WORKDIR /srv/manuscript
COPY launch.mjs ./
COPY app/ ./app/
USER node
EXPOSE 8080
CMD ["node","launch.mjs"]
