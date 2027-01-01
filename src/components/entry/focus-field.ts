/** Brings the block of a wrong field into view and puts the cursor in its first control. */
export function focusField(id: string) {
  const block = document.getElementById(id);
  if (!block) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tall = block.getBoundingClientRect().height > window.innerHeight * 0.6;
  block.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: tall ? "nearest" : "center" });
  const controls = "input:not([type=hidden]):not([tabindex='-1']), select, textarea, button, [tabindex='0']";
  (block.matches(controls) ? block : block.querySelector<HTMLElement>(controls))?.focus({ preventScroll: true });
}
