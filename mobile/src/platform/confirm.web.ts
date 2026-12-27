/** `Alert` does nothing in a browser. */
export function confirm({ title, message }: { title: string; message: string }): Promise<boolean> {
  return Promise.resolve(window.confirm(`${title}\n\n${message}`));
}
