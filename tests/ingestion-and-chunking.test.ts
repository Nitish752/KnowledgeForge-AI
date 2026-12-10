import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ChunkingStrategy, DocumentStatus, Role } from '../src/shared/types/domain.ts';
import { createServerApp } from '../src/server/app.ts';
import { DocumentParserRegistry } from '../src/server/adapters/parsers/documentParsers.ts';
import { ChunkingEngine, DEFAULT_CHUNKING_CONFIG } from '../src/server/services/ingestion/chunkingEngine.ts';
import { SEEDED_IDS } from '../src/server/seed/seedDemoData.ts';

describe('Document Parsing, OCR Boundary & 7-Strategy Chunking Engine', () => {
  const parser = new DocumentParserRegistry();

  it('parses Markdown, CSV, JSON, HTML, valid DOCX, and text-layer PDF accurately', async () => {
    const mdRes = await parser.parseDocument(
      Buffer.from('# Architecture\n\n## Gateway\nRate limit is 5000 rpm.\n| Tier | RPM |\n| --- | --- |\n| Pro | 5000 |'),
      'arch.md',
      'text/markdown',
    );
    expect(mdRes.ok).toBe(true);
    expect(mdRes.extractedHeadings).toContain('Gateway');
    expect(mdRes.tableCount).toBe(1);

    const csvRes = await parser.parseDocument(
      Buffer.from('Plan,Limit\nStandard,600\nEnterprise,5000'),
      'tiers.csv',
      'text/csv',
    );
    expect(csvRes.ok).toBe(true);
    expect(csvRes.tableCount).toBe(1);
    expect(csvRes.normalizedText).toContain('Enterprise');

    const jsonRes = await parser.parseDocument(
      Buffer.from(JSON.stringify({ service: { name: 'Gateway', timeoutMs: 3000 } })),
      'config.json',
      'application/json',
    );
    expect(jsonRes.ok).toBe(true);
    expect(jsonRes.normalizedText).toContain('service.timeoutMs: 3000');

    const htmlRes = await parser.parseDocument(
      Buffer.from('<html><body><h1>Security</h1><script>alert(1)</script><p>MFA is required.</p></body></html>'),
      'sec.html',
      'text/html',
    );
    expect(htmlRes.ok).toBe(true);
    expect(htmlRes.normalizedText).toContain('MFA is required.');
    expect(htmlRes.normalizedText).not.toContain('alert(1)');

    // Build genuine OpenXML .docx archive using fflate
    const docxXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>HR Travel Policy</w:t></w:r></w:p>
          <w:p><w:r><w:t>Flight bookings require manager sign-off 14 days in advance.</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const zipped = zipSync({ 'word/document.xml': strToU8(docxXml) });
    const docxRes = await parser.parseDocument(
      Buffer.from(zipped),
      'travel-policy.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(docxRes.ok).toBe(true);
    expect(docxRes.extractedHeadings).toContain('HR Travel Policy');
    expect(docxRes.normalizedText).toContain('14 days in advance');

    // Text-layer PDF
    const textPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Page >> endobj\nstream\nBT (Enterprise Compliance Policy Section 4.1) Tj ET\nendstream\n%%EOF',
      'latin1',
    );
    const pdfRes = await parser.parseDocument(textPdf, 'compliance.pdf', 'application/pdf');
    expect(pdfRes.ok).toBe(true);
    expect(pdfRes.normalizedText).toContain('Enterprise Compliance Policy');
  });

  it('explicitly fails scanned/image-only PDFs with OCR_INTEGRATION_REQUIRED (never marks READY)', async () => {
    const server = createServerApp();
    await server.ready;

    const scannedPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Page /Subtype /Image >> endobj\nSCANNED_PDF_NO_TEXT_LAYER\n%%EOF',
      'latin1',
    );

    const ctx = {
      userId: 'usr_priya',
      userEmail: 'priya.nair@acmecloud.demo',
      userName: 'Priya Nair',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.KNOWLEDGE_MANAGER,
    };

    const uploaded = await server.ingestion.uploadDocument(ctx, {
      collectionId: SEEDED_IDS.COL_ENG,
      title: 'Scanned Contract PDF',
      originalFilename: 'scanned-contract.pdf',
      mimeType: 'application/pdf',
      buffer: scannedPdf,
      author: 'Legal Ops',
      sourceSystem: 'Scanner',
      tags: ['scanned'],
      accessScope: 'INHERIT_COLLECTION',
      allowedRoles: [],
      autoProcess: true,
    });

    expect(uploaded.document.status).toBe(DocumentStatus.FAILED);
    expect(uploaded.document.errorCode).toBe('OCR_INTEGRATION_REQUIRED');
    expect(uploaded.document.failedStage).toBe(DocumentStatus.PARSING);
    expect(uploaded.document.chunkCount).toBe(0);
  });

  it('supports all 7 chunking strategies without empty or duplicate chunks', async () => {
    const server = createServerApp();
    await server.ready;
    const docs = server.repo.listDocuments(SEEDED_IDS.ORG_ACME, SEEDED_IDS.WS_ACME_CORE);
    const sampleDoc = docs[0];
    const engine = new ChunkingEngine();
    const parsed = await parser.parseDocument(
      Buffer.from(sampleDoc.normalizedContent, 'utf8'),
      sampleDoc.originalFilename,
      sampleDoc.mimeType,
    );

    for (const strategy of Object.values(ChunkingStrategy)) {
      const chunks = engine.chunkDocument(
        sampleDoc,
        parsed.sections,
        { ...DEFAULT_CHUNKING_CONFIG, strategy, targetChunkSize: 280, maxChunkSize: 450 },
        ['test'],
      );
      expect(chunks.length).toBeGreaterThan(0);
      const checksums = new Set(chunks.map((c) => c.contentChecksum));
      expect(checksums.size).toBe(chunks.length);
      for (const chk of chunks) {
        expect(chk.textContent.trim().length).toBeGreaterThan(0);
        expect(chk.documentId).toBe(sampleDoc.id);
        expect(chk.organizationId).toBe(SEEDED_IDS.ORG_ACME);
        expect(chk.tokenEstimate).toBeGreaterThan(0);
      }
    }
  });
});
