export interface ResearchReportData {
  generatedAt: string;
  title: string;
  subtitle: string;
  problemStatement: string;
  imageFamilyDescription: string;
  datasetMethodology: {
    totalDatasets: number;
    totalImages: number;
    verifiedGroundTruthImages: number;
    categoryDistribution: Array<{ category: string; count: number }>;
    limitations: string[];
  };
  taskGenerationMethodology: {
    totalTasks: number;
    taskFamilies: string[];
    duplicatePrevention: string;
  };
  groundTruthVerification: {
    humanVerifiedAnnotations: number;
    disputedAnnotations: number;
    policy: string;
  };
  evaluationSummary: {
    totalExperiments: number;
    evaluatedModels: string[];
    latestMetrics: Array<{
      experimentId: string;
      name: string;
      model: string;
      accuracy: number | null;
      f1: number | null;
      meanIoU: number | null;
      mAP50: number | null;
      avgLatencyMs: number;
    }>;
  };
  strengths: string[];
  weaknesses: string[];
  failureExamples: Array<{
    experimentName: string;
    model: string;
    errorCategory: string;
    explanation: string;
  }>;
  futureImprovements: string[];
}

function escapePdfText(str: string): string {
  return str
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapTextLines(text: string, maxChars = 88): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length > maxChars) {
      if (current) lines.push(current);
      current = w;
    } else {
      current = (current + ' ' + w).trim();
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/**
 * Pure Node.js binary PDF 1.4 generator with multi-page layout and Helvetica typography.
 * Produces a valid application/pdf binary without external native dependencies.
 */
export function generateResearchReportPdf(report: ResearchReportData): Buffer {
  const pageLines: Array<Array<{ text: string; bold?: boolean; size?: number }>> = [];
  let currentPage: Array<{ text: string; bold?: boolean; size?: number }> = [];
  const MAX_LINES_PER_PAGE = 48;

  const pushLine = (text: string, opts?: { bold?: boolean; size?: number }) => {
    if (currentPage.length >= MAX_LINES_PER_PAGE) {
      pageLines.push(currentPage);
      currentPage = [];
    }
    currentPage.push({ text, bold: opts?.bold, size: opts?.size });
  };

  const pushSection = (heading: string, bodyParagraphs: string[]) => {
    pushLine('');
    pushLine(heading, { bold: true, size: 12 });
    for (const p of bodyParagraphs) {
      for (const line of wrapTextLines(p, 88)) {
        pushLine(line, { size: 10 });
      }
    }
  };

  pushLine(report.title, { bold: true, size: 16 });
  pushLine(report.subtitle, { bold: true, size: 11 });
  pushLine(`Generated: ${report.generatedAt}`, { size: 9 });

  pushSection('1. Problem Statement & Image Family', [
    report.problemStatement,
    report.imageFamilyDescription,
  ]);

  pushSection('2. Dataset & Ground-Truth Methodology', [
    `Datasets: ${report.datasetMethodology.totalDatasets} | Infrastructure Images: ${report.datasetMethodology.totalImages} | Human-Verified GT Images: ${report.datasetMethodology.verifiedGroundTruthImages}`,
    `Class Distribution: ${report.datasetMethodology.categoryDistribution.map((c) => `${c.category}: ${c.count}`).join(', ') || 'No images recorded'}`,
    `Ground Truth Policy: ${report.groundTruthVerification.policy}`,
    `Approved Human GT Annotations: ${report.groundTruthVerification.humanVerifiedAnnotations} | Flagged Disagreements: ${report.groundTruthVerification.disputedAnnotations}`,
  ]);

  pushSection('3. Visual Task Factory & Reproducibility', [
    `Total Tasks Stored: ${report.taskGenerationMethodology.totalTasks}`,
    `Supported Task Families: ${report.taskGenerationMethodology.taskFamilies.join('; ')}`,
    `Duplicate Control: ${report.taskGenerationMethodology.duplicatePrevention}`,
  ]);

  pushSection('4. Model Evaluation Results', [
    `Total Recorded Experiments: ${report.evaluationSummary.totalExperiments}`,
    ...(report.evaluationSummary.latestMetrics.length === 0
      ? ['No live or baseline evaluation experiments have been executed yet.']
      : report.evaluationSummary.latestMetrics.map(
          (m) =>
            `${m.name} [${m.model}] — Acc: ${m.accuracy ?? 'N/A'}%, Macro F1: ${m.f1 ?? 'N/A'}%, Mean IoU: ${m.meanIoU ?? 'N/A'}, mAP@0.5: ${m.mAP50 ?? 'N/A'}%, Latency: ${m.avgLatencyMs}ms`,
        )),
  ]);

  pushSection('5. Observed Strengths, Weaknesses & Failure Examples', [
    ...report.strengths.map((s) => `Strength: ${s}`),
    ...report.weaknesses.map((w) => `Weakness: ${w}`),
    ...(report.failureExamples.length === 0
      ? ['No evaluation failure examples recorded yet.']
      : report.failureExamples.slice(0, 8).map((f) => `Failure [${f.errorCategory} · ${f.model}]: ${f.explanation}`)),
  ]);

  pushSection('6. Dataset Limitations & Future Improvements', [
    ...report.datasetMethodology.limitations.map((l) => `Limitation: ${l}`),
    ...report.futureImprovements.map((imp) => `Next Step: ${imp}`),
  ]);

  if (currentPage.length > 0) pageLines.push(currentPage);

  // Build PDF objects
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font Regular, 4: Font Bold
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const pageObjNums: number[] = [];
  const baseObjNum = 5;

  const pageContents = pageLines.map((lines, idx) => {
    const contentObjNum = baseObjNum + idx * 2;
    const pageObjNum = baseObjNum + idx * 2 + 1;
    pageObjNums.push(pageObjNum);

    const streamOps: string[] = ['BT'];
    let y = 755;
    for (const ln of lines) {
      const font = ln.bold ? '/F2' : '/F1';
      const size = ln.size || 10;
      streamOps.push(`${font} ${size} Tf`);
      streamOps.push(`1 0 0 1 48 ${y} Tm`);
      streamOps.push(`(${escapePdfText(ln.text)}) Tj`);
      y -= size + 4;
    }
    streamOps.push('ET');
    const streamStr = streamOps.join('\n');
    return {
      contentObj: `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(streamStr, 'utf8')} >>\nstream\n${streamStr}\nendstream\nendobj\n`,
      pageObj: `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`,
    };
  });

  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
  for (const p of pageContents) {
    objects.push(p.contentObj);
    objects.push(p.pageObj);
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
