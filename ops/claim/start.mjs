import { claimServer } from './server.mjs';
claimServer('/var/lib/arq-claim').listen(18770,'127.0.0.1');
