FROM node
MAINTAINER dev@example.com
ENV NPM_TOKEN=npm_abc123
WORKDIR /app
COPY package.json .
RUN apt-get update
RUN apt-get install curl
RUN npm install
ADD . /app
RUN cd /app && npm run build
CMD ["npm", "start"]
CMD ["node", "server.js"]
