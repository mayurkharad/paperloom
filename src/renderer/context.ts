import { createContext, useContext, useEffect, useRef } from 'react';
import type { ToolId } from '../shared/tools';
import type { Settings } from './api';

export type ToolName = ToolId | 'workflow';
export type AppApi = {
  settings: Settings;
  save: (patch: any) => Promise<void>;
  setSettings: (s: Settings) => void;
  version: string;
  platform: string;
  openDocs: (paths: string[], page?: number) => void;
  openTool: (t: ToolName, files?: string[], extra?: any) => void;
  openFiles: (paths: string[]) => void;
  openSettings: () => void;
  pick: () => void;
  /** Close the page in front. */
  leave: () => void;
};
export const AppContext = createContext<AppApi>(null as any);
export const useApp = () => useContext(AppContext);

/** Menu commands and shortcuts go to whichever tab is in front. */
type Handler = (cmd: string, data?: any) => boolean | void;
const handlers = new Set<{ fn: Handler }>();
export function sendCommand(cmd: string, data?: any): boolean {
  for (const h of [...handlers].reverse()) if (h.fn(cmd, data)) return true;
  return false;
}
export function useCommand(active: boolean, fn: Handler) {
  const ref = useRef({ fn });
  ref.current.fn = fn;
  useEffect(() => {
    if (!active) return;
    const h = { fn: (c: string, d?: any) => ref.current.fn(c, d) };
    handlers.add(h);
    return () => {
      handlers.delete(h);
    };
  }, [active]);
}
