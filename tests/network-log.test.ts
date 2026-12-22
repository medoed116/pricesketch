import { expect, test } from 'bun:test';
import { fetchFailureMessage } from '../src/ui/network-log';

test('intentional fetch cancellation does not become a network error', () => {
  const controller = new AbortController();
  controller.abort();
  expect(fetchFailureMessage(controller.signal.reason, controller.signal)).toBeUndefined();
  expect(fetchFailureMessage(new DOMException('aborted', 'AbortError'), controller.signal)).toBeUndefined();
});

test('timeout remains visible even if fetch rejects with AbortError', () => {
  const controller = new AbortController();
  controller.abort(new DOMException('deadline', 'TimeoutError'));
  expect(fetchFailureMessage(controller.signal.reason, controller.signal)).toBe('Истекло время ожидания.');
  expect(fetchFailureMessage(new DOMException('aborted', 'AbortError'), controller.signal)).toBe('Истекло время ожидания.');
});

test('network failures and unmatched AbortErrors are never silently ignored', () => {
  const controller = new AbortController();
  const failure = new TypeError('Load failed');
  expect(fetchFailureMessage(failure, controller.signal)).toBe('Load failed');
  expect(fetchFailureMessage(new DOMException('unexpected', 'AbortError'), controller.signal)).toBe('unexpected');
  controller.abort();
  expect(fetchFailureMessage(failure, controller.signal)).toBe('Load failed');
  expect(fetchFailureMessage(new Error('HTTP 503'))).toBe('HTTP 503');
});
