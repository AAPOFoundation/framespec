export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: true };

/** Preserve the handler's compact JSON and its teaching refusal verbatim. */
export function result(value: object | Error): ToolResult {
  if (value instanceof Error) return { content: [{ type: 'text', text: value.message }], isError: true };
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}
