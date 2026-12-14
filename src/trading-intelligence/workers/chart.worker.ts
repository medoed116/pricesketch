import {createChartDispatcher} from './chart-dispatcher';
const dispatcher=createChartDispatcher();
self.onmessage=e=>self.postMessage(dispatcher.dispatch(e.data));
