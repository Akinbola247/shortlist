import { connectAnna } from './anna';

/**
 * Saves a generated file. Inside Anna the bytes go to the user's app file store and the
 * host page opens the save dialog (files.download), since the sandboxed iframe cannot.
 * In a plain browser it falls back to an object-URL download.
 */
export async function saveFile(filename: string, contentType: string, bytes: Uint8Array): Promise<'anna' | 'browser'> {
  const anna = await connectAnna();
  if (anna) {
    try {
      return await saveViaAnna(anna, filename, contentType, bytes);
    } catch {
      /* host file store unavailable: fall back to a direct browser download */
    }
  }
  return saveViaBrowser(filename, contentType, bytes);
}

async function saveViaAnna(anna: NonNullable<Awaited<ReturnType<typeof connectAnna>>>, filename: string, contentType: string, bytes: Uint8Array): Promise<'anna'> {
  {
    const path = `exports/${Date.now()}-${filename}`;
    const init = await anna.files.upload_init({ path, content_type: contentType, size: bytes.byteLength });
    const put = await fetch(init.put_url, { method: 'PUT', headers: { 'Content-Type': contentType, ...(init.headers ?? {}) }, body: bytes as unknown as BodyInit });
    if (!put.ok) throw new Error(`Upload to Anna storage failed (${put.status}).`);
    await anna.files.upload_finalize({ path, size: bytes.byteLength });
    await anna.files.download({ path, filename });
    return 'anna';
  }
}

function saveViaBrowser(filename: string, contentType: string, bytes: Uint8Array): 'browser' {
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: contentType }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'browser';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
