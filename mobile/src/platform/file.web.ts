export async function readFile(uri: string): Promise<Blob> {
  return (await fetch(uri)).blob();
}
