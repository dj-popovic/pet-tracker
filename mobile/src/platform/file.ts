import { File } from 'expo-file-system';

/** A local file as a part of a form. */
export function readFile(uri: string): Promise<Blob> {
  return Promise.resolve(new File(uri) as unknown as Blob);
}
