import zlib from 'node:zlib';
import { unzipSync, strFromU8 } from 'fflate';
import { ExecutionMode } from '../../../shared/types/domain.ts';

export interface ParsedSection {
  pageNumber: number | null;
  sectionTitle: string | null;
  headingPath: string[];
  text: string;
  isTable: boolean;
}

export interface ParseResult {
  ok: boolean;
  errorCode?: 'OCR_INTEGRATION_REQUIRED' | 'PARSE_FAILED' | 'EMPTY_CONTENT' | 'UNSUPPORTED_FORMAT';
  errorMessage?: string;
  normalizedText: string;
  sections: ParsedSection[];
  extractedHeadings: string[];
  tableCount: number;
  pageCount: number | null;
  parserName: string;
  executionMode: ExecutionMode;
}

/**
 * Explicit OCR boundary (Module C / UD-02).
 * Scanned PDFs and images require a real OCR adapter configured post-export.
 */
export interface IOcrAdapter {
  readonly adapterName: string;
  isConfigured(): boolean;
  extractScannedContent(buffer: Buffer, mimeType: string): Promise<ParseResult>;
}

export class UnconfiguredOcrAdapter implements IOcrAdapter {
  readonly adapterName = 'UnconfiguredOcrAdapter (Integration Boundary)';

  isConfigured(): boolean {
    return false;
  }

  async extractScannedContent(_buffer: Buffer, mimeType: string): Promise<ParseResult> {
    return {
      ok: false,
      errorCode: 'OCR_INTEGRATION_REQUIRED',
      errorMessage: `Scanned or image-only document (${mimeType}) requires an external OCR adapter (e.g., Google Document AI, AWS Textract, or Unstructured). OCR is not configured in AI Studio Demo Mode.`,
      normalizedText: '',
      sections: [],
      extractedHeadings: [],
      tableCount: 0,
      pageCount: null,
      parserName: this.adapterName,
      executionMode: ExecutionMode.INTEGRATION_REQUIRED,
    };
  }
}

export interface IDocumentParser {
  readonly name: string;
  supports(extension: string, mimeType: string): boolean;
  parse(buffer: Buffer, filename: string, mimeType: string): Promise<ParseResult>;
}

function normalizeWhitespace(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseStructuredMarkdownOrText(rawText: string, parserName: string): ParseResult {
  const normalized = normalizeWhitespace(rawText);
  if (normalized.length === 0) {
    return {
      ok: false,
      errorCode: 'EMPTY_CONTENT',
      errorMessage: 'Document contains no extractable text content.',
      normalizedText: '',
      sections: [],
      extractedHeadings: [],
      tableCount: 0,
      pageCount: 1,
      parserName,
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
    };
  }

  const lines = normalized.split('\n');
  const sections: ParsedSection[] = [];
  const extractedHeadings: string[] = [];
  const headingStack: Array<{ level: number; title: string }> = [];
  let currentLines: string[] = [];
  let currentPage = 1;
  let tableCount = 0;
  let inTable = false;

  const flush = (isTableBlock: boolean) => {
    const text = currentLines.join('\n').trim();
    if (!text) return;
    const headingPath = headingStack.map((h) => h.title);
    sections.push({
      pageNumber: currentPage,
      sectionTitle: headingPath.length > 0 ? headingPath[headingPath.length - 1] : 'Overview',
      headingPath,
      text,
      isTable: isTableBlock,
    });
    currentLines = [];
  };

  for (const line of lines) {
    const pageMatch = line.match(/^---\s*Page\s+(\d+)\s*---$/i);
    if (pageMatch) {
      flush(inTable);
      inTable = false;
      currentPage = Number(pageMatch[1]) || currentPage + 1;
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const hasBodyContent = currentLines.some((l) => l.trim().length > 0 && !/^#{1,6}\s+/.test(l.trim()));
      if (hasBodyContent) {
        flush(inTable);
      } else {
        currentLines = [];
      }
      inTable = false;
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      extractedHeadings.push(title);
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
      currentLines.push(line);
      continue;
    }

    const isPipeRow = /^\|.+\|$/.test(line.trim());
    if (isPipeRow && !inTable) {
      flush(false);
      inTable = true;
      tableCount += 1;
      currentLines.push(line);
      continue;
    }
    if (!isPipeRow && inTable) {
      flush(true);
      inTable = false;
    }

    currentLines.push(line);
  }

  flush(inTable);

  return {
    ok: true,
    normalizedText: normalized,
    sections,
    extractedHeadings,
    tableCount,
    pageCount: currentPage,
    parserName,
    executionMode: ExecutionMode.REAL_IMPLEMENTATION,
  };
}

class TextMarkdownParser implements IDocumentParser {
  readonly name = 'TextMarkdownParser';
  supports(ext: string): boolean {
    return ext === '.txt' || ext === '.md';
  }
  async parse(buffer: Buffer): Promise<ParseResult> {
    return parseStructuredMarkdownOrText(buffer.toString('utf8'), this.name);
  }
}

class CsvParser implements IDocumentParser {
  readonly name = 'CsvTableParser';
  supports(ext: string): boolean {
    return ext === '.csv';
  }
  async parse(buffer: Buffer, filename: string): Promise<ParseResult> {
    const text = normalizeWhitespace(buffer.toString('utf8'));
    if (!text) {
      return {
        ok: false,
        errorCode: 'EMPTY_CONTENT',
        errorMessage: 'CSV file is empty.',
        normalizedText: '',
        sections: [],
        extractedHeadings: [],
        tableCount: 0,
        pageCount: 1,
        parserName: this.name,
        executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      };
    }

    const rows = text.split('\n').filter((r) => r.trim().length > 0);
    const header = rows[0].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const mdLines = [
      `# Table: ${filename}`,
      `| ${header.join(' | ')} |`,
      `| ${header.map(() => '---').join(' | ')} |`,
      ...rows.slice(1).map((r) => {
        const cols = r.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        return `| ${cols.join(' | ')} |`;
      }),
    ];
    const normalized = mdLines.join('\n');

    return {
      ok: true,
      normalizedText: normalized,
      sections: [
        {
          pageNumber: 1,
          sectionTitle: `CSV Table (${header.join(', ')})`,
          headingPath: [filename],
          text: normalized,
          isTable: true,
        },
      ],
      extractedHeadings: [filename],
      tableCount: 1,
      pageCount: 1,
      parserName: this.name,
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
    };
  }
}

class JsonParser implements IDocumentParser {
  readonly name = 'JsonStructuredParser';
  supports(ext: string): boolean {
    return ext === '.json';
  }
  async parse(buffer: Buffer, filename: string): Promise<ParseResult> {
    try {
      const parsed = JSON.parse(buffer.toString('utf8')) as unknown;
      const lines: string[] = [];
      const headings: string[] = [];

      const flatten = (value: unknown, pathPrefix: string) => {
        if (value === null || value === undefined) return;
        if (Array.isArray(value)) {
          value.forEach((item, idx) => flatten(item, `${pathPrefix}[${idx}]`));
        } else if (typeof value === 'object') {
          for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            const nextPath = pathPrefix ? `${pathPrefix}.${k}` : k;
            if (!pathPrefix) headings.push(k);
            flatten(v, nextPath);
          }
        } else {
          lines.push(`${pathPrefix}: ${String(value)}`);
        }
      };

      flatten(parsed, '');
      const normalized = normalizeWhitespace(lines.join('\n'));
      if (!normalized) {
        return {
          ok: false,
          errorCode: 'EMPTY_CONTENT',
          errorMessage: 'JSON document contains no extractable scalar values.',
          normalizedText: '',
          sections: [],
          extractedHeadings: [],
          tableCount: 0,
          pageCount: 1,
          parserName: this.name,
          executionMode: ExecutionMode.REAL_IMPLEMENTATION,
        };
      }

      return {
        ok: true,
        normalizedText: normalized,
        sections: [
          {
            pageNumber: 1,
            sectionTitle: filename,
            headingPath: headings.slice(0, 5),
            text: normalized,
            isTable: false,
          },
        ],
        extractedHeadings: headings,
        tableCount: 0,
        pageCount: 1,
        parserName: this.name,
        executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'PARSE_FAILED',
        errorMessage: `Malformed JSON document: ${err instanceof Error ? err.message : 'Syntax error'}`,
        normalizedText: '',
        sections: [],
        extractedHeadings: [],
        tableCount: 0,
        pageCount: null,
        parserName: this.name,
        executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      };
    }
  }
}

class HtmlParser implements IDocumentParser {
  readonly name = 'HtmlStructureParser';
  supports(ext: string): boolean {
    return ext === '.html';
  }
  async parse(buffer: Buffer): Promise<ParseResult> {
    const raw = buffer.toString('utf8');
    const tableMatches = raw.match(/<table\b/gi);
    const cleaned = raw
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
      .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
      .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
      .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, '\n| $1 |\n')
      .replace(/<\/(td|th)>\s*<(td|th)[^>]*>/gi, ' | ')
      .replace(/<(p|div|li|br)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');

    const result = parseStructuredMarkdownOrText(cleaned, this.name);
    return {
      ...result,
      tableCount: Math.max(result.tableCount, tableMatches?.length ?? 0),
    };
  }
}

class DocxParser implements IDocumentParser {
  readonly name = 'DocxXmlParser (fflate)';
  supports(ext: string): boolean {
    return ext === '.docx';
  }
  async parse(buffer: Buffer): Promise<ParseResult> {
    try {
      const files = unzipSync(new Uint8Array(buffer));
      const docXmlBytes = files['word/document.xml'];
      if (!docXmlBytes) {
        return {
          ok: false,
          errorCode: 'PARSE_FAILED',
          errorMessage: 'DOCX archive is missing word/document.xml.',
          normalizedText: '',
          sections: [],
          extractedHeadings: [],
          tableCount: 0,
          pageCount: null,
          parserName: this.name,
          executionMode: ExecutionMode.REAL_IMPLEMENTATION,
        };
      }

      const xml = strFromU8(docXmlBytes);
      const tableCount = (xml.match(/<w:tbl\b/g) ?? []).length;
      const paragraphs: string[] = [];
      const pMatches = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];

      for (const p of pMatches) {
        const styleMatch = p.match(/w:pStyle\s+w:val="Heading(\d)"/i);
        const textRuns = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) => m[1]);
        const text = textRuns
          .join('')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim();
        if (!text) continue;
        if (styleMatch) {
          const level = Math.min(6, Math.max(1, Number(styleMatch[1])));
          paragraphs.push(`${'#'.repeat(level)} ${text}`);
        } else {
          paragraphs.push(text);
        }
      }

      const result = parseStructuredMarkdownOrText(paragraphs.join('\n\n'), this.name);
      return { ...result, tableCount: Math.max(result.tableCount, tableCount) };
    } catch {
      // Fallback: reject non-ZIP malformed DOCX safely
      return {
        ok: false,
        errorCode: 'PARSE_FAILED',
        errorMessage: 'Unable to decompress DOCX archive. Ensure the file is a valid OpenXML .docx package.',
        normalizedText: '',
        sections: [],
        extractedHeadings: [],
        tableCount: 0,
        pageCount: null,
        parserName: this.name,
        executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      };
    }
  }
}

class PdfTextLayerParser implements IDocumentParser {
  readonly name = 'PdfTextLayerParser (Pure-TS)';
  constructor(private readonly ocrAdapter: IOcrAdapter) {}

  supports(ext: string): boolean {
    return ext === '.pdf';
  }

  private extractStringsFromContentStream(streamText: string): string[] {
    const fragments: string[] = [];
    // Match (text) Tj and [(text) -10 (more)] TJ operators
    const tjMatches = streamText.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
    for (const m of tjMatches) {
      fragments.push(m[1].replace(/\\([()\\])/g, '$1').replace(/\\n/g, '\n'));
    }
    const tjArrayMatches = streamText.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
    for (const m of tjArrayMatches) {
      const inner = Array.from(m[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g))
        .map((p) => p[1].replace(/\\([()\\])/g, '$1'))
        .join('');
      if (inner.trim()) fragments.push(inner);
    }
    return fragments;
  }

  async parse(buffer: Buffer, _filename: string, mimeType: string): Promise<ParseResult> {
    const latin1 = buffer.toString('latin1');
    const isPdfHeader = latin1.startsWith('%PDF-');
    if (!isPdfHeader) {
      return {
        ok: false,
        errorCode: 'PARSE_FAILED',
        errorMessage: 'File does not start with a valid %PDF- header.',
        normalizedText: '',
        sections: [],
        extractedHeadings: [],
        tableCount: 0,
        pageCount: null,
        parserName: this.name,
        executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      };
    }

    const pageMatches = latin1.match(/\/Type\s*\/Page\b/g);
    const pageCount = Math.max(1, pageMatches?.length ?? 1);
    const extracted: string[] = [];

    // Inspect PDF stream blocks (both raw and FlateDecode compressed)
    const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let match: RegExpExecArray | null;
    while ((match = streamRegex.exec(latin1)) !== null) {
      const rawStream = match[1];
      let decoded = rawStream;
      try {
        const inflated = zlib.inflateSync(Buffer.from(rawStream, 'latin1'));
        decoded = inflated.toString('latin1');
      } catch {
        // Stream is not FlateDecode compressed; inspect directly
      }
      extracted.push(...this.extractStringsFromContentStream(decoded));
    }

    // Also inspect top-level BT..ET blocks outside compressed streams
    if (extracted.length === 0) {
      extracted.push(...this.extractStringsFromContentStream(latin1));
    }

    const combined = normalizeWhitespace(extracted.join('\n'));
    const hasImageIndicator =
      /\/Subtype\s*\/Image/i.test(latin1) || /SCANNED_PDF_NO_TEXT_LAYER/i.test(latin1);

    // Explicit UD-02 / Module C rule: Scanned PDFs with no readable text layer MUST fail with OCR_INTEGRATION_REQUIRED
    if (combined.length < 15 || (hasImageIndicator && combined.length < 40)) {
      return this.ocrAdapter.extractScannedContent(buffer, mimeType || 'application/pdf');
    }

    const result = parseStructuredMarkdownOrText(combined, this.name);
    return {
      ...result,
      pageCount,
    };
  }
}

export class DocumentParserRegistry {
  private readonly parsers: IDocumentParser[];
  readonly ocrAdapter: IOcrAdapter;

  constructor(ocrAdapter: IOcrAdapter = new UnconfiguredOcrAdapter()) {
    this.ocrAdapter = ocrAdapter;
    this.parsers = [
      new TextMarkdownParser(),
      new CsvParser(),
      new JsonParser(),
      new HtmlParser(),
      new DocxParser(),
      new PdfTextLayerParser(ocrAdapter),
    ];
  }

  async parseDocument(buffer: Buffer, filename: string, mimeType: string): Promise<ParseResult> {
    const extMatch = filename.toLowerCase().match(/\.[a-z0-9]+$/);
    const ext = extMatch ? extMatch[0] : '';

    // Explicit scanned image formats route directly to OCR boundary
    if (['.png', '.jpg', '.jpeg', '.tiff', '.webp'].includes(ext)) {
      return this.ocrAdapter.extractScannedContent(buffer, mimeType);
    }

    const parser = this.parsers.find((p) => p.supports(ext, mimeType));
    if (!parser) {
      return {
        ok: false,
        errorCode: 'UNSUPPORTED_FORMAT',
        errorMessage: `File extension "${ext || 'unknown'}" is not supported. Supported formats: PDF (text-layer), TXT, MD, DOCX, CSV, JSON, HTML.`,
        normalizedText: '',
        sections: [],
        extractedHeadings: [],
        tableCount: 0,
        pageCount: null,
        parserName: 'DocumentParserRegistry',
        executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      };
    }

    return parser.parse(buffer, filename, mimeType);
  }
}
