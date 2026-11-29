import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, TabStopPosition, TabStopType, TextRun } from 'docx';

/**
 * POST /api/export  body: TailoredCv
 * Returns { filename, contentType, base64 } for an ATS-friendly .docx:
 * single column, real text (no tables or text boxes), standard section names.
 */

export type TailoredCv = {
  name: string;
  headline?: string;
  contact?: string[];
  summary?: string;
  highlights?: string[];
  experience?: { role: string; org: string; dates?: string; location?: string; bullets: string[] }[];
  skills?: string[];
  education?: { degree: string; school: string; dates?: string }[];
  extras?: { title: string; items: string[] }[];
  targetRole?: string;
  targetCompany?: string;
};

const INK = '1B1B1F';
const MUTED = '5A5A66';

function cors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

const str = (v: unknown, max = 600) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const arr = <T>(v: unknown, max = 40): T[] => (Array.isArray(v) ? (v.slice(0, max) as T[]) : []);

function section(title: string) {
  return new Paragraph({
    spacing: { before: 280, after: 100 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: INK, space: 2 } },
    children: [new TextRun({ text: title.toUpperCase(), bold: true, size: 21, color: INK, characterSpacing: 40 })],
  });
}

function bullet(text: string) {
  return new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [new TextRun({ text, size: 21, color: INK })] });
}

export function buildDocx(cv: TailoredCv): Document {
  const kids: Paragraph[] = [];
  kids.push(new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.LEFT, spacing: { after: 40 }, children: [new TextRun({ text: str(cv.name, 120) || 'Your Name', bold: true, size: 40, color: INK })] }));
  if (str(cv.headline)) kids.push(new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: str(cv.headline, 200), size: 23, color: MUTED })] }));
  const contact = arr<string>(cv.contact, 8).map((c) => str(c, 120)).filter(Boolean);
  if (contact.length) kids.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: contact.join('  |  '), size: 19, color: MUTED })] }));

  if (str(cv.summary, 1500)) {
    kids.push(section('Summary'));
    kids.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: str(cv.summary, 1500), size: 21, color: INK })] }));
  }

  const hl = arr<string>(cv.highlights, 6).map((h) => str(h)).filter(Boolean);
  if (hl.length) {
    kids.push(section('Key Qualifications'));
    for (const h of hl) kids.push(bullet(h));
  }

  const exp = arr<any>(cv.experience, 12);
  if (exp.length) {
    kids.push(section('Experience'));
    for (const e of exp) {
      kids.push(
        new Paragraph({
          spacing: { before: 120, after: 20 },
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          children: [new TextRun({ text: str(e.role, 160), bold: true, size: 22, color: INK }), new TextRun({ text: `\t${str(e.dates, 60)}`, size: 20, color: MUTED })],
        }),
      );
      const org = [str(e.org, 160), str(e.location, 80)].filter(Boolean).join(' · ');
      if (org) kids.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: org, italics: true, size: 21, color: MUTED })] }));
      for (const b of arr<string>(e.bullets, 12)) if (str(b)) kids.push(bullet(str(b)));
    }
  }

  const skills = arr<string>(cv.skills, 60).map((s) => str(s, 60)).filter(Boolean);
  if (skills.length) {
    kids.push(section('Skills'));
    kids.push(new Paragraph({ children: [new TextRun({ text: skills.join(' · '), size: 21, color: INK })] }));
  }

  const edu = arr<any>(cv.education, 8);
  if (edu.length) {
    kids.push(section('Education'));
    for (const e of edu) {
      kids.push(
        new Paragraph({
          spacing: { after: 60 },
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          children: [new TextRun({ text: [str(e.degree, 160), str(e.school, 160)].filter(Boolean).join(', '), size: 21, color: INK }), new TextRun({ text: `\t${str(e.dates, 60)}`, size: 20, color: MUTED })],
        }),
      );
    }
  }

  for (const x of arr<any>(cv.extras, 6)) {
    const items = arr<string>(x.items, 20).map((i) => str(i)).filter(Boolean);
    if (!str(x.title, 60) || !items.length) continue;
    kids.push(section(str(x.title, 60)));
    for (const i of items) kids.push(bullet(i));
  }

  return new Document({
    creator: 'Shortlist',
    title: `${str(cv.name, 120)} CV`,
    styles: { default: { document: { run: { font: 'Calibri' } } } },
    sections: [{ properties: { page: { margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } }, children: kids }],
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST /api/export with the CV JSON.' });
  try {
    const cv = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as TailoredCv;
    if (!cv || typeof cv !== 'object' || !str(cv.name, 120)) return res.status(400).json({ error: 'The CV needs at least a name.' });
    const buf = await Packer.toBuffer(buildDocx(cv));
    const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40);
    const filename = [slug(str(cv.name, 120)), slug(str(cv.targetCompany, 80)), 'CV'].filter(Boolean).join('_') + '.docx';
    return res.status(200).json({ filename, contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', base64: buf.toString('base64') });
  } catch {
    return res.status(400).json({ error: 'Could not build the document from that CV data.' });
  }
}
