import { dispatchKillZoneRequest } from './kill-zone-dispatcher';
self.onmessage = event => self.postMessage(dispatchKillZoneRequest(event.data));
