export function copyTextToClipboard(text: string): Promise<boolean>
export function downloadBlob(blob: Blob, filename: string): void
export function downloadJson(data: unknown, filename: string): void
export function formatDateTime(value: string): string
export function readJsonStorage<T>(key: string, fallback: T): T
export function writeJsonStorage(key: string, value: unknown): boolean
