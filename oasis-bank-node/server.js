'use strict';
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '127.0.0.1';

const app = createApp();
app.server.listen(PORT, HOST, () => {
  console.log(`بنك الواحة التعليمي يعمل على http://${HOST}:${PORT}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => app.close().then(() => process.exit(0)));
}
