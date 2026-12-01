FROM node:24-alpine

COPY . /usr/src

WORKDIR /usr/src

RUN npm install --no-audit --no-fund

RUN npm run build

ENTRYPOINT ["/bin/sh", "-c" , "npm start"]