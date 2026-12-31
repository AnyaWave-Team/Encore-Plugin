FROM node:22-alpine
WORKDIR /app
COPY encore.mjs .
RUN mkdir data && chown node:node data
USER node
# reachable from the AnyaWave container; do not publish this port to the internet
ENV ENCORE_HOST=0.0.0.0
VOLUME /app/data
CMD ["node", "encore.mjs"]
