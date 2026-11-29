// Reads a CV file in the browser. Nothing is uploaded: text extraction happens on-device.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function readCv(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (file.size > 8 * 1024 * 1024) throw new Error('That file is over 8 MB. Export a smaller PDF or paste the text.');
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return readPdf(await file.arrayBuffer());
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return tidy(value);
  }
  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) return tidy(await file.text());
  throw new Error('Use a PDF, Word (.docx) or text file, or paste your CV.');
}

async function readPdf(buf: ArrayBuffer): Promise<string> {
  const doc = await pdfjs.getDocument({ data: buf, isEvalSupported: false }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 8); i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = '';
    let lastY: number | null = null;
    const lines: string[] = [];
    for (const it of content.items as any[]) {
      const y = Math.round(it.transform?.[5] ?? 0);
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line);
        line = '';
      }
      line += (line && !line.endsWith(' ') && !String(it.str).startsWith(' ') ? ' ' : '') + it.str;
      lastY = y;
    }
    lines.push(line);
    pages.push(lines.join('\n'));
  }
  const text = tidy(pages.join('\n\n'));
  if (text.length < 80) throw new Error('This PDF has no selectable text (it may be a scan). Paste your CV text instead.');
  return text;
}

function tidy(s: string): string {
  return s.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
