# Shortlist

**Get shortlisted, not filtered out.** Shortlist is an AI job-application copilot that runs as an [Anna](https://anna.partners) App.

Paste a job link (or the description) and add your CV once. In about 30 seconds you get:

- **Match score** with a requirement-by-requirement breakdown (covered / partly / gap) that quotes your own CV as evidence
- **Keywords** screeners look for, found and missing
- **Tailored CV** with every rewrite shown next to your original line. Shortlist rephrases and reorders but never invents employers, numbers or skills, and flags any rewrite it cannot trace back to your CV
- **ATS-friendly Word CV** download (single column, real text)
- **Cover letter** in your own voice, and **five interview questions** with STAR answers built from your experience
- **Tracker** that keeps every kit from draft to offer

Install on Anna: https://anna.partners/store/@kenzman/shortlist · Landing page: https://shortlist-anna.vercel.app

## How it works

```mermaid
flowchart LR
  U[User in Anna] --> W[Shortlist window<br/>static SPA in a sandboxed iframe]
  W -- job link --> J[Vercel /api/job<br/>Greenhouse, Lever, Ashby feeds<br/>JSON-LD, page text]
  W -- CV file --> R[On-device reading<br/>pdf.js, mammoth]
  W -- 4 prompts + fact check --> L[Anna llm.complete<br/>user's model and credits]
  W -- kit + tracker --> S[Anna storage]
  W -- tailored CV --> X[Vercel /api/export<br/>.docx] --> F[Anna files.download]
```

- **AI**: four `llm.complete` calls through the Anna host (fit analysis, CV tailoring, cover letter, interview prep), plus one repair call when a draft fails the fact check. No API keys in the app; runs are billed to the user's Anna credits.
- **Honesty guard** (`app/src/lib/grounding.ts`): every sentence about the candidate in the tailored CV, cover letter and interview answers must cite CV text word for word, and every content word in it must be backed by the CV sentences it cites. A word the CV only uses in a negation ("did not close the incident") can't appear as a positive claim, so "logged" can't turn into "resolved". Cover-letter sentences that cite nothing may describe the role only in the posting's own words. Failing sentences get one rewrite, then are removed (CV bullets fall back to the CV's own wording). Results the CV doesn't state are shown as prompts for the applicant to fill in, outside the drafted answer.
- **Job reader** (`web/api/job.ts`): official public feeds for Greenhouse, Lever and Ashby; schema.org `JobPosting` JSON-LD for other career sites; main-text fallback; private-network URLs are refused.
- **Export** (`web/api/export.ts`): builds a clean single-column Word document with the `docx` library; the app saves it through Anna's host-mediated `files.download` (with a direct browser fallback).

## Repository

```
manifest.json, app.json   Anna App manifest (schema 4) and store listing
app/                      the App bundle source (Vite, React, TypeScript) → builds into bundle/
web/                      Vercel project: landing page, privacy page, /api/job, /api/export
samples/                  fictional sample CV for testing
```

## Run it

```bash
npm --prefix app install && npm --prefix app run build   # builds bundle/
anna-app validate                                        # schema + UI checks
anna-app dev                                             # local Anna harness (add a saved PAT for real LLM calls)
anna-app apps push && anna-app apps cut <version>        # publish a new version
```

The web API deploys to Vercel from `web/` (`vercel deploy --prod`).

## Privacy

CVs are read on the device; kits are stored in the user's own Anna account; the Vercel API stores nothing. See https://shortlist-anna.vercel.app/privacy.html
