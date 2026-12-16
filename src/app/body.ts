// Reads an application/x-www-form-urlencoded body. Decoding the bytes
// ourselves is the same as req.text(), without the Workers runtime warning
// that a form body "does not appear to be text" on every POST.
export async function formBody(req: Request): Promise<URLSearchParams> {
  return new URLSearchParams(new TextDecoder().decode(await req.arrayBuffer()));
}
