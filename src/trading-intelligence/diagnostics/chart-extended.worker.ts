import {createChartDispatcher} from '../workers/chart-dispatcher';
const dispatcher=createChartDispatcher('diagnostic-heavy-v1');
self.onmessage=e=>self.postMessage(dispatcher.dispatch(e.data));
