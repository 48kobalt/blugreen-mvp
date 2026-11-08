/**
 * The 6-digit instructor key from whatever was typed or pasted: "Your instructor key: 123 456",
 * " 123456\n" and "123-456" all give "123456". Pasting used to fail because the field cut the
 * text to 6 characters before the digits were picked out (QA feedback, 2026-10-19).
 */
export function extractKey(text: string): string {
  const digits = text.replace(/\D/g, '');
  // A pasted email line may hold other numbers; a run of exactly 6 digits wins.
  const run = text.match(/(?<!\d)\d{3}[\s-]?\d{3}(?!\d)/);
  if (run) return run[0].replace(/\D/g, '');
  return digits.slice(0, 6);
}
