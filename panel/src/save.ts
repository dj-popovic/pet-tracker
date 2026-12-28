/** Offers a file from the server for saving, as if it were a link. */
export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Later, because the browser reads it only after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
