import { projectIdm } from './idm-chart-projection';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ id: data.id, levels: projectIdm(data.input, data.parameters, data.archiveEnds) });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error).slice(0, 1024) });
  }
};
