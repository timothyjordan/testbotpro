/**
 * Extract the test code from a model response. We instruct the model to return a
 * single fenced code block; this pulls it out (and tolerates a model that
 * forgets the fences by returning the whole response).
 */
export function extractCodeBlock(response: string): string {
  const fenced = /```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)```/i.exec(response);
  if (fenced && fenced[1]) return fenced[1].trim();
  return response.trim();
}
