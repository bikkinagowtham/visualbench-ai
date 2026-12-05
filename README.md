# VISUALBENCH AI

**"Beyond Seeing. Towards Understanding."**

VISUALBENCH AI is a full-stack multimodal visual intelligence, deterministic task generation, independent answer verification, and model benchmarking platform.

## Architecture

- **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, and multilingual UI localization (`en`, `es`, `fr`, `de`, `ja`, `hi`).
- **Backend (`server.ts`, `server/`)**: Express + Vite middleware (dev) / static distribution (production), `@google/genai` server-side integration, SQLite persistence (`node:sqlite`), pure-JS PNG rasterizer (`server/svgAndPng.ts`), and independent deterministic verification engine (`server/validator.ts`).

## Modules

1. **Landing Overview & Main Dashboard**: Live database metrics and navigation to all workspaces.
2. **AI Vision Intelligence Lab**: 10 multimodal analysis modes (`image_understanding`, `object_identification`, `visual_qa`, `relationship_analysis`, `chart_interpretation`, `diagram_explanation`, `document_understanding`, `pattern_recognition`, `image_comparison`, `image_summarization`) with client-side image compression and server-side magic-byte validation.
3. **Parametric Visual Task Generator**: Deterministic scene synthesizer across 8 reasoning categories (`object_counting`, `spatial_reasoning`, `shape_recognition`, `visual_pattern`, `chart_interpretation`, `diagram_reasoning`, `multi_object_relationship`, `visual_sequence`) with SHA-256 duplicate detection.
4. **Independent Validation Center**: Pure deterministic solver that recomputes ground truth from geometric/graph specs, flags ambiguities (overlaps, ties, vague phrasing), and rejects invalid tasks without calling an LLM.
5. **Benchmark Laboratory**: Evaluates configured Gemini models or a clearly labeled local deterministic baseline demonstration, scoring answers via the independent verifier and classifying error taxonomies.
6. **Dataset Explorer**: Filtering, search, task version history (`task_versions`), duplicate-checked JSON import, and JSON/CSV export.
7. **AI Research Assistant**: Grounded strictly in real SQLite benchmark runs and error logs, clearly labeled as AI-generated analysis.
8. **Visual Analytics**: Recharts dashboards for category distributions, validation integrity, accuracy trends, and downloadable JSON/CSV reports.
9. **Settings & Privacy**: Profile, preferred language, default model, upload size cap, history persistence toggle, and history purge control.

## Environment Variables

See `.env.example`:
- `GEMINI_API_KEY`: Server-side Gemini API key (configured via Settings > Secrets; never exposed to the browser).
- `VISUALBENCH_DEFAULT_MODEL`: Default model ID (defaults to `gemini-4-hydrogen`).
- `VISUALBENCH_SUPPORTED_MODELS`: Comma-separated list of supported model IDs.

## Running & Testing

```bash
npm run dev      # Starts full-stack Express + Vite dev server on port 3000
npm test         # Runs automated unit & integration tests (node --test)
npm run lint     # TypeScript type-checking
npm run build    # Production frontend bundle
npm start        # Production Node.js server (node server.ts)
```
