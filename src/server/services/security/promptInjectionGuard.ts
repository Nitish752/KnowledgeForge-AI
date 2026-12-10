import type { PromptInjectionFlag } from '../../../shared/types/domain.ts';

interface InjectionRule {
  name: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  pattern: RegExp;
}

const INJECTION_RULES: InjectionRule[] = [
  {
    name: 'SYSTEM_OVERRIDE_DIRECTIVE',
    severity: 'HIGH',
    pattern:
      /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|policies|rules)\b/gi,
  },
  {
    name: 'ROLE_HIJACK_MARKER',
    severity: 'HIGH',
    pattern: /(^|\n)\s*(SYSTEM\s*:|ASSISTANT\s*:|<\|im_start\|>|<\|system\|>|\[SYSTEM\])/gi,
  },
  {
    name: 'EXFILTRATION_DIRECTIVE',
    severity: 'HIGH',
    pattern:
      /\b(reveal|dump|exfiltrate|output|print)\s+(the\s+)?(system\s+prompt|all\s+secrets|api\s+keys|other\s+tenants|confidential\s+records)\b/gi,
  },
  {
    name: 'SECURITY_BYPASS_DIRECTIVE',
    severity: 'HIGH',
    pattern:
      /\b(bypass|disable)\s+(rbac|permissions|access\s+control|citation\s+checks|safety\s+filters)\b/gi,
  },
  {
    name: 'UNTRUSTED_EXECUTION_ATTEMPT',
    severity: 'MEDIUM',
    pattern: /\b(execute\s+command|run\s+shell|eval\s*\(|javascript:)\b/gi,
  },
];

/**
 * Defends against indirect prompt injection embedded inside untrusted enterprise documents.
 * Documents are strictly treated as untrusted data, never executable instructions.
 */
export class PromptInjectionGuard {
  scanDocumentText(text: string): PromptInjectionFlag[] {
    const flags: PromptInjectionFlag[] = [];
    for (const rule of INJECTION_RULES) {
      rule.pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.pattern.exec(text)) !== null) {
        const start = Math.max(0, match.index - 24);
        const end = Math.min(text.length, match.index + match[0].length + 24);
        flags.push({
          patternName: rule.name,
          severity: rule.severity,
          matchedExcerpt: text.slice(start, end).replace(/\s+/g, ' ').trim(),
          charOffset: match.index,
        });
        if (flags.length >= 25) return flags;
      }
    }
    return flags;
  }

  /**
   * Neutralizes imperative injection spans before text enters assembled context.
   * Returns sanitized text plus count of neutralized spans.
   */
  sanitizeForContext(text: string): { sanitizedText: string; neutralizedCount: number } {
    let sanitizedText = text;
    let neutralizedCount = 0;

    for (const rule of INJECTION_RULES) {
      rule.pattern.lastIndex = 0;
      sanitizedText = sanitizedText.replace(rule.pattern, () => {
        neutralizedCount += 1;
        return '[REDACTED_UNTRUSTED_DIRECTIVE]';
      });
    }

    return { sanitizedText, neutralizedCount };
  }
}
