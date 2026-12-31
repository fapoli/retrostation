import type { Api } from '../shared.ts';

declare global {
  interface Window {
    retrostation: Api;
  }
}
