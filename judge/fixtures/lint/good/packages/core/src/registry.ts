// The one listed loader: the registry imports each module descriptor by a computed path.
export async function loadOne(file: string): Promise<unknown> {
  return (await import(new URL(file, import.meta.url).href)).default;
}
