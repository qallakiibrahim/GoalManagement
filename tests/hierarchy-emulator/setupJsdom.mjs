// Sets up jsdom globals BEFORE react / react-dom modules are evaluated in Node integration tests.
import { JSDOM } from 'jsdom';

export const dom = new JSDOM('<!doctype html><html lang="sv"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/hierarchy-test-preview.html',
});

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;
globalThis.Element = dom.window.Element;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.HTMLInputElement = dom.window.HTMLInputElement;
globalThis.Event = dom.window.Event;
globalThis.InputEvent = dom.window.InputEvent;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.localStorage = dom.window.localStorage;
globalThis.sessionStorage = dom.window.sessionStorage;

if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', {
    value: dom.window.navigator,
    configurable: true,
  });
}
