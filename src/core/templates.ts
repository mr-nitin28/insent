/**
 * Pure core message template rendering, previewing, and safety enforcement.
 */

import { UnknownVariableError, TemplateTooLongError } from "./errors";

export const ALLOWED_TEMPLATE_VARIABLES = [
  "username",
  "link",
  "post_id",
  "account_username",
] as const;

export type TemplateVariable = (typeof ALLOWED_TEMPLATE_VARIABLES)[number];

export interface RenderContext {
  readonly username?: string;
  readonly link?: string;
  readonly post_id?: string;
  readonly account_username?: string;
}

/**
 * Parses spintax patterns like "{Hey|Hi|Hello}" into a randomized choice.
 * Recursively resolves nested spintax expressions.
 */
export function parseSpintax(text: string, deterministicFirst = false): string {
  const spintaxRegex = /\{([^{}]+?\|[^{}]+?)\}/g;
  let current = text;
  let iterations = 0;
  while (spintaxRegex.test(current) && iterations < 10) {
    current = current.replace(spintaxRegex, (_, optionsStr: string) => {
      const options = optionsStr.split("|");
      if (deterministicFirst) {
        return options[0] ?? "";
      }
      const chosen = options[Math.floor(Math.random() * options.length)] ?? "";
      return chosen;
    });
    iterations++;
  }
  return current;
}

function renderInternal(
  template: string,
  context: RenderContext,
  disclosureText: string | undefined,
  deterministicSpintax: boolean,
): string {
  const randomizedTemplate = parseSpintax(template, deterministicSpintax);

  const variableRegex = /\{([a-zA-Z0-9_]+)\}/g;
  let match: RegExpExecArray | null;

  while ((match = variableRegex.exec(randomizedTemplate)) !== null) {
    const varName = match[1];
    if (varName && !ALLOWED_TEMPLATE_VARIABLES.includes(varName as TemplateVariable)) {
      throw new UnknownVariableError(varName);
    }
  }

  let rendered = randomizedTemplate.replace(variableRegex, (_, varName: string) => {
    const val = context[varName as TemplateVariable];
    return val !== undefined && val !== null ? String(val) : "";
  });

  if (disclosureText && disclosureText.trim().length > 0) {
    rendered = `${rendered.trim()}\n\n${disclosureText.trim()}`;
  }

  return rendered;
}

/**
 * Renders a message template safely:
 * - Resolves Spintax anti-spam variations ({Hey|Hello|Hi})
 * - Substitutes safe variables ({username}, {link}, etc.)
 * - Throws UnknownVariableError on any unauthorized {variable}
 * - Appends the business disclosure line
 * - Throws TemplateTooLongError if exceeding maxLength
 */
export function renderTemplate(
  template: string,
  context: RenderContext,
  disclosureText?: string,
  maxLength = 1000,
): string {
  const rendered = renderInternal(template, context, disclosureText, false);
  if (rendered.length > maxLength) {
    throw new TemplateTooLongError(rendered.length, maxLength);
  }
  return rendered;
}

/**
 * Deterministic preview renderer for UI & dry-run simulations.
 * Never throws; returns rendered text and any validation error message.
 */
export function previewTemplate(
  template: string,
  context: RenderContext,
  disclosureText?: string,
  maxLength = 1000,
): { rendered: string; length: number; error: string | null } {
  try {
    const rendered = renderInternal(template, context, disclosureText, true);
    const error =
      rendered.length > maxLength
        ? `Exceeds maximum length (${rendered.length}/${maxLength} chars)`
        : null;
    return { rendered, length: rendered.length, error };
  } catch (err: unknown) {
    return {
      rendered: template,
      length: template.length,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
