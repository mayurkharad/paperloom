import { ToolError } from './engine.ts';

/** Word, PowerPoint and Excel to PDF need more memory than phones allow, so these tools are not offered there. */
export async function officeToPdf(..._: any[]): Promise<void> {
  throw new ToolError('unknown', 'This tool is not available on Android.');
}
export const stopOffice = (_id?: string) => {};
